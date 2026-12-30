/*
  E-GUARD — commande temps réel du bras prototype (2 NEMA 17, sans pince)
  Matériel : Arduino Mega 2560 + 2 drivers TB6560 empilés + 2 fins de course.
  Aucune bibliothèque à installer.

  Commandes reçues (115200 bauds, une par ligne) :
    HOME T1=-21.9 T4=16.3    homing ; angles des butées FC1 et FC2
    MOVE T1=10.0 T4=-22.0    consigne en degrés (les autres champs sont ignorés)
    STOP                     arrêt : le bras freine et garde sa position
  Retour (25 fois par seconde) :
    T1:10.00 T4:-22.00 R:1 F:0      R = homing fait, F = capteurs touchés (1 : FC1, 2 : FC2)

  >>> À VÉRIFIER AVANT LE PREMIER ESSAI : la section RÉGLAGES ci-dessous. <<<
*/

// ===================== RÉGLAGES =====================
// Axe 1 = Bras 1 (θ1), axe 2 = manivelle (θ4).
// Sur chaque TB6560 : CLK+, CW+ et EN+ aux broches ci-dessous ; CLK-, CW- et EN- reliés ensemble à GND (fils noirs).
const uint8_t PIN_CLK[2]  = {4, 7};           // CLK+, fil marron : pas
const uint8_t PIN_DIR[2]  = {3, 6};           // CW+, fil orange : sens
const uint8_t PIN_EN[2]   = {2, 5};           // EN+, fil jaune : activation
const uint8_t EN_ACTIF    = LOW;              // niveau de EN+ qui alimente le moteur ; mettre HIGH si les moteurs restent libres
const uint8_t PIN_FDC[2]  = {52, 53};         // FC1 (θ1 minimum), FC2 (θ4 maximum) ; l'autre fil à GND
const bool    FC_NORMALEMENT_FERME = false;   // true si le contact est câblé en NF (plus sûr)
const float   MICROPAS    = 16;               // doit être égal au réglage DIP des TB6560 (tableau imprimé sur la carte)
const float   REDUCTION[2] = {1.0, 1.0};      // 1 = moteur en prise directe
const int8_t  SENS[2]     = {1, 1};           // mettre -1 si l'axe tourne à l'envers
const uint8_t LARGEUR_PAS = 12;               // µs : les entrées du TB6560 passent par des optocoupleurs
const uint8_t ATTENTE_SENS = 25;              // µs entre un changement de sens et le pas suivant

const float   VITESSE_MAX[2] = {70, 70};      // °/s
const float   ACCEL[2]       = {250, 250};    // °/s²
const float   VITESSE_ORIGINE = 8;            // °/s
const float   COURSE_ORIGINE  = 130;          // ° : abandon si aucune butée n'est trouvée

const float   ECART_PERDU = 4;                // ° : un capteur touché plus loin que prévu = pas perdus
// ====================================================

const float PAS_PAR_DEGRE[2] = {200.0 * MICROPAS * REDUCTION[0] / 360.0, 200.0 * MICROPAS * REDUCTION[1] / 360.0};

struct Axe {
  volatile long position = 0;   // en pas
  long cible = 0;
  float vitesse = 0;            // pas/s, signée
  unsigned long dernierPas = 0;
  int8_t sens = 0;              // dernier sens envoyé au driver
};
Axe axe[2];

bool origineFaite = false;
bool origineEnCours = false;
bool butee[2];
float angleButee[2];
long departOrigine[2];
bool contact[2] = {false, false};   // état filtré des fins de course

char ligne[80];
uint8_t nLigne = 0;
char sortie[64];
uint8_t iSortie = 0, nSortie = 0;

bool contactBrut(uint8_t i) {
  bool haut = digitalRead(PIN_FDC[i]) == HIGH;
  return FC_NORMALEMENT_FERME ? haut : !haut;
}

float angle(uint8_t i) { return axe[i].position / PAS_PAR_DEGRE[i]; }

void message(const __FlashStringHelper *m) {
  while (iSortie < nSortie) Serial.write(sortie[iSortie++]);   // termine la télémétrie en cours
  Serial.println(m);
}

// ---------------------------------------------------------------- Moteurs pas à pas
void regulerVitesse(uint8_t i, float dt) {
  Axe &a = axe[i];
  float voulue;
  if (origineEnCours) {
    voulue = butee[i] ? 0 : (i == 0 ? -1 : 1) * VITESSE_ORIGINE * PAS_PAR_DEGRE[i];
  } else {
    // Rejoint la consigne en gardant de quoi freiner : suit un trajet continu comme un saut isolé
    float ecart = a.cible - a.position;
    float v = min(VITESSE_MAX[i] * PAS_PAR_DEGRE[i], sqrt(2 * ACCEL[i] * PAS_PAR_DEGRE[i] * fabs(ecart)));
    v = min(v, 15 * fabs(ecart));
    voulue = ecart > 0 ? v : -v;
  }
  float saut = ACCEL[i] * PAS_PAR_DEGRE[i] * dt;
  a.vitesse += constrain(voulue - a.vitesse, -saut, saut);
}

void avancerMoteur(uint8_t i) {
  Axe &a = axe[i];
  float v = fabs(a.vitesse);
  if (v < 2) return;
  if (!origineEnCours && a.position == a.cible && v < 60) { a.vitesse = 0; return; }
  unsigned long t = micros();
  if (t - a.dernierPas < (unsigned long)(1000000.0 / v)) return;
  bool positif = a.vitesse > 0;
  // Un fin de course enfoncé interdit d'aller plus loin dans sa direction
  if (contact[i] && positif == (i == 1)) {
    a.vitesse = 0;
    if (!origineEnCours) a.cible = a.position;
    return;
  }
  a.dernierPas = t;
  int8_t sens = positif ? 1 : -1;
  if (sens != a.sens) {
    a.sens = sens;
    digitalWrite(PIN_DIR[i], (sens == SENS[i]) ? HIGH : LOW);
    delayMicroseconds(ATTENTE_SENS);
  }
  digitalWrite(PIN_CLK[i], HIGH);
  delayMicroseconds(LARGEUR_PAS);
  digitalWrite(PIN_CLK[i], LOW);
  a.position += positif ? 1 : -1;
}

void arreter() {
  for (uint8_t i = 0; i < 2; i++) {
    // Point atteint en freinant normalement
    float d = a_freinage(i);
    axe[i].cible = axe[i].position + (long)(axe[i].vitesse > 0 ? d : -d);
  }
  if (origineEnCours) { origineEnCours = false; message(F("ERR homing interrompu")); }
}
float a_freinage(uint8_t i) { return axe[i].vitesse * axe[i].vitesse / (2 * ACCEL[i] * PAS_PAR_DEGRE[i]); }

// Lecture filtrée : 4 mesures identiques à 1 ms d'écart, car les fils des moteurs parasitent ceux des capteurs.
void lireContacts() {
  static unsigned long dernier = 0;
  static uint8_t compte[2] = {0, 0};
  if (millis() == dernier) return;
  dernier = millis();
  for (uint8_t i = 0; i < 2; i++) {
    if (contactBrut(i) == contact[i]) { compte[i] = 0; continue; }
    if (++compte[i] < 4) continue;
    compte[i] = 0;
    contact[i] = !contact[i];
    if (contact[i]) toucher(i);
  }
}

// Un capteur vient d'être touché. La position de cet axe est alors connue exactement.
void toucher(uint8_t i) {
  if (origineEnCours || !origineFaite || fabs(angle(i) - angleButee[i]) <= ECART_PERDU) return;
  origineFaite = false;
  for (uint8_t k = 0; k < 2; k++) { axe[k].vitesse = 0; axe[k].cible = axe[k].position; }
  message(F("ERR Position perdue : refaites le homing"));
}

// Les deux axes vont vers leur butée à la même vitesse : θ1 + θ4 reste constant,
// le parallélogramme ne peut donc pas s'écraser, quelle que soit la position de départ.
void suivreOrigine() {
  if (!origineEnCours) return;
  for (uint8_t i = 0; i < 2; i++) {
    if (!butee[i] && contact[i]) {
      butee[i] = true;
      axe[i].vitesse = 0;
      axe[i].position = axe[i].cible = lround(angleButee[i] * PAS_PAR_DEGRE[i]);
      message(i == 0 ? F("INFO FC1 touche") : F("INFO FC2 touche"));
    }
    if (!butee[i] && labs(axe[i].position - departOrigine[i]) > COURSE_ORIGINE * PAS_PAR_DEGRE[i]) {
      origineEnCours = false;
      for (uint8_t k = 0; k < 2; k++) { axe[k].vitesse = 0; axe[k].cible = axe[k].position; }
      message(F("ERR fin de course introuvable : verifier SENS et le cablage"));
      return;
    }
  }
  if (butee[0] && butee[1]) {
    origineEnCours = false;
    origineFaite = true;
    message(F("HOMED"));
  }
}

// ---------------------------------------------------------------- Commandes
bool champ(const char *cle, float &v) {
  char *p = strstr(ligne, cle);
  if (!p) return false;
  char *fin;
  p += strlen(cle);
  v = strtod(p, &fin);
  return fin != p && !isnan(v) && !isinf(v);
}

void traiterLigne() {
  float t1, t4;
  if (strncmp(ligne, "MOVE", 4) == 0) {
    if (!origineFaite) { message(F("ERR faire HOME avant MOVE")); return; }
    if (!champ("T1=", t1) || !champ("T4=", t4)) { message(F("ERR MOVE incomplet")); return; }
    // Dernière barrière : le PC contrôle déjà la pose, la carte refuse l'aberrant
    if (t1 < angleButee[0] - 0.5 || t1 > 76 || t4 > angleButee[1] + 0.5 || t4 < -76 || fabs(t1 + t4) > 69) { message(F("ERR consigne hors limites")); return; }
    axe[0].cible = lround(t1 * PAS_PAR_DEGRE[0]);
    axe[1].cible = lround(t4 * PAS_PAR_DEGRE[1]);
  } else if (strncmp(ligne, "STOP", 4) == 0) {
    arreter();
  } else if (strncmp(ligne, "HOME", 4) == 0) {
    if (!champ("T1=", t1) || !champ("T4=", t4)) { message(F("ERR HOME incomplet")); return; }
    angleButee[0] = t1; angleButee[1] = t4;
    for (uint8_t i = 0; i < 2; i++) { butee[i] = false; departOrigine[i] = axe[i].position; }
    origineFaite = false;
    origineEnCours = true;
    message(F("INFO homing en cours"));
  } else {
    message(F("ERR commande inconnue"));
  }
}

void lireSerie() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\r') continue;
    if (c == '\n') { ligne[nLigne] = 0; if (nLigne) traiterLigne(); nLigne = 0; }
    else if (nLigne < sizeof(ligne) - 1) ligne[nLigne++] = c;
    else nLigne = 0;   // ligne trop longue : ignorée
  }
}

void preparerTelemetrie() {
  if (iSortie < nSortie) return;   // la précédente n'est pas encore partie
  char a[10], b[10];
  dtostrf(angle(0), 0, 2, a); dtostrf(angle(1), 0, 2, b);
  nSortie = snprintf(sortie, sizeof(sortie), "T1:%s T4:%s R:%d F:%d\n", a, b,
                     origineFaite ? 1 : 0, (contact[0] ? 1 : 0) | (contact[1] ? 2 : 0));
  iSortie = 0;
}

void setup() {
  Serial.begin(115200);
  for (uint8_t i = 0; i < 2; i++) {
    pinMode(PIN_CLK[i], OUTPUT); pinMode(PIN_DIR[i], OUTPUT); pinMode(PIN_FDC[i], INPUT_PULLUP);
    digitalWrite(PIN_EN[i], EN_ACTIF); pinMode(PIN_EN[i], OUTPUT);
  }
  message(F("INFO E-GUARD pret, faire le homing"));
}

void loop() {
  static unsigned long tVitesse = 0, tTelemetrie = 0;
  unsigned long maintenant = millis();
  lireSerie();
  lireContacts();
  avancerMoteur(0);
  avancerMoteur(1);
  suivreOrigine();

  if (maintenant - tVitesse >= 5) {
    float dt = (maintenant - tVitesse) / 1000.0;
    tVitesse = maintenant;
    regulerVitesse(0, min(dt, 0.02f));
    regulerVitesse(1, min(dt, 0.02f));
  }
  if (maintenant - tTelemetrie >= 40) { tTelemetrie = maintenant; preparerTelemetrie(); }
  // Envoi par petits morceaux : une ligne complète bloquerait les moteurs
  while (iSortie < nSortie && Serial.availableForWrite() > 0) Serial.write(sortie[iSortie++]);
}
