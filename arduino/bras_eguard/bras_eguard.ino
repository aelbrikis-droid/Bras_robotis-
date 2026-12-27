/*
  E-GUARD — commande temps réel du bras (2 NEMA 17 + 2 Dynamixel AX-12A)
  Carte conseillée : Arduino Mega 2560 (port Serial1 pour les AX-12A) + shield CNC (A4988 / DRV8825).
  Aucune bibliothèque à installer.

  Commandes reçues (115200 bauds, une par ligne) :
    MOVE T1=10.0 T4=-22.0 T3=-22.0 G=18.0   consigne : angles en degrés, demi-ouverture de pince en mm
    HOME T1=-21.9 T4=16.3                   prise d'origine ; angles des butées FC1 et FC2
    STOP                                    arrêt : le bras freine et garde sa position
  Retour (25 fois par seconde) :
    T1:10.00 T4:-22.00 T3:-22.0 G:18.0 R:1 F:0

  >>> À RÉGLER AVANT LE PREMIER ESSAI : la section RÉGLAGES ci-dessous. <<<
*/

// ===================== RÉGLAGES =====================
// Axe 1 = Bras 1 (θ1), axe 2 = manivelle (θ4). Broches d'un shield CNC : moteurs X et Y.
const uint8_t PIN_PAS[2]  = {2, 3};
const uint8_t PIN_DIR[2]  = {5, 6};
const uint8_t PIN_ACTIVATION = 8;             // commun aux drivers, actif à l'état bas
const uint8_t PIN_FC[2]   = {9, 10};          // FC1 (θ1 minimum), FC2 (θ4 maximum)
const bool    FC_NORMALEMENT_FERME = false;   // true si le contact est câblé en NF (plus sûr)
const float   MICROPAS    = 16;               // cavaliers du shield
const float   REDUCTION[2] = {1.0, 1.0};      // 1 = moteur en prise directe
const int8_t  SENS[2]     = {1, 1};           // mettre -1 si l'axe tourne à l'envers

const float   VITESSE_MAX[2] = {70, 70};      // °/s
const float   ACCEL[2]       = {250, 250};    // °/s²
const float   VITESSE_ORIGINE = 8;            // °/s
const float   COURSE_ORIGINE  = 130;          // ° : abandon si aucune butée n'est trouvée

// Dynamixel AX-12A sur Serial1 (Mega : TX1 = 18, RX1 = 19), bus demi-duplex
const long    AX_DEBIT    = 1000000;
const int8_t  AX_PIN_SENS = 4;                // broche direction du tampon demi-duplex (-1 si aucune)
const uint8_t AX_POIGNET  = 1, AX_PINCE = 2;  // identifiants des servos
const int     POIGNET_ZERO = 512;             // position servo pour θ3 = 0°
const int8_t  POIGNET_SENS = 1;
const int     PINCE_POS_10 = 512, PINCE_POS_26 = 700;  // positions servo pour G = 10 mm et G = 26 mm
const int     PINCE_COUPLE = 400;             // 0 à 1023 : limite l'effort de serrage
const int     AX_VITESSE   = 200;             // unités AX-12A (1 = 0,111 tr/min)
// ====================================================

const float PAS_PAR_DEGRE[2] = {200.0 * MICROPAS * REDUCTION[0] / 360.0, 200.0 * MICROPAS * REDUCTION[1] / 360.0};

struct Axe {
  volatile long position = 0;   // en pas
  long cible = 0;
  float vitesse = 0;            // pas/s, signée
  unsigned long dernierPas = 0;
};
Axe axe[2];

bool axRepond[2] = {false, false};   // un servo muet est supposé à sa consigne
float poignetCible = 0, pinceCible = 18, poignetMesure = 0, pinceMesure = 18;
bool origineFaite = false;
bool origineEnCours = false;
bool butee[2];
float angleButee[2];
long departOrigine[2];
bool asservi = false;           // vrai dès qu'une consigne a été reçue

char ligne[80];
uint8_t nLigne = 0;
char sortie[96];
uint8_t iSortie = 0, nSortie = 0;

bool finDeCourse(uint8_t i) {
  bool haut = digitalRead(PIN_FC[i]) == HIGH;
  return FC_NORMALEMENT_FERME ? haut : !haut;
}

float angle(uint8_t i) { return axe[i].position / PAS_PAR_DEGRE[i]; }

void message(const __FlashStringHelper *m) {
  while (iSortie < nSortie) Serial.write(sortie[iSortie++]);   // termine la télémétrie en cours
  Serial.println(m);
}

// ---------------------------------------------------------------- Dynamixel
#if defined(HAVE_HWSERIAL1)
#define AX_PRESENT 1
void axEnvoyer(uint8_t id, uint8_t instruction, const uint8_t *p, uint8_t n) {
  if (AX_PIN_SENS >= 0) digitalWrite(AX_PIN_SENS, HIGH);
  uint8_t somme = id + n + 2 + instruction;
  Serial1.write(0xFF); Serial1.write(0xFF); Serial1.write(id); Serial1.write(n + 2); Serial1.write(instruction);
  for (uint8_t i = 0; i < n; i++) { Serial1.write(p[i]); somme += p[i]; }
  Serial1.write((uint8_t)~somme);
  Serial1.flush();
  if (AX_PIN_SENS >= 0) digitalWrite(AX_PIN_SENS, LOW);
  while (Serial1.available()) Serial1.read();   // efface l'écho éventuel
}
void axEcrire16(uint8_t id, uint8_t registre, int v) {
  uint8_t p[3] = {registre, (uint8_t)(v & 0xFF), (uint8_t)(v >> 8)};
  axEnvoyer(id, 0x03, p, 3);
}
// Lecture sans attente : la réponse est récupérée au fil de loop()
uint8_t axIdLu = 0, axTampon[8], axN = 0;
void axDemanderPosition(uint8_t id) {
  uint8_t p[2] = {36, 2};
  axIdLu = id; axN = 0;
  axEnvoyer(id, 0x02, p, 2);
}
void axLireReponse() {
  while (Serial1.available()) {
    uint8_t c = Serial1.read();
    if (axN < 2 && c != 0xFF) { axN = 0; continue; }
    if (axN == 2 && c == 0xFF) continue;
    axTampon[axN++] = c;
    if (axN < 8) continue;
    axN = 0;
    uint8_t somme = 0;
    for (uint8_t i = 2; i < 7; i++) somme += axTampon[i];
    if (axTampon[2] != axIdLu || axTampon[3] != 4 || (uint8_t)~somme != axTampon[7]) continue;
    int pos = axTampon[5] | (axTampon[6] << 8);
    axRepond[axIdLu == AX_POIGNET ? 0 : 1] = true;
    if (axIdLu == AX_POIGNET) poignetMesure = POIGNET_SENS * (pos - POIGNET_ZERO) * 300.0 / 1023.0;
    else pinceMesure = 10 + (pos - PINCE_POS_10) * 16.0 / (PINCE_POS_26 - PINCE_POS_10);
  }
}
#else
#define AX_PRESENT 0
#endif

void appliquerServos() {
#if AX_PRESENT
  axEcrire16(AX_POIGNET, 30, constrain(POIGNET_ZERO + (int)(POIGNET_SENS * poignetCible * 1023.0 / 300.0), 0, 1023));
  axEcrire16(AX_PINCE, 30, constrain(PINCE_POS_10 + (int)((pinceCible - 10) * (PINCE_POS_26 - PINCE_POS_10) / 16.0), 0, 1023));
#endif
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
  if (finDeCourse(i) && positif == (i == 1)) {
    a.vitesse = 0;
    if (!origineEnCours) a.cible = a.position;
    return;
  }
  a.dernierPas = t;
  digitalWrite(PIN_DIR[i], (positif == (SENS[i] > 0)) ? HIGH : LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_PAS[i], HIGH);
  delayMicroseconds(3);
  digitalWrite(PIN_PAS[i], LOW);
  a.position += positif ? 1 : -1;
}

void arreter() {
  for (uint8_t i = 0; i < 2; i++) {
    // Point atteint en freinant normalement
    float d = a_freinage(i);
    axe[i].cible = axe[i].position + (long)(axe[i].vitesse > 0 ? d : -d);
  }
  if (origineEnCours) { origineEnCours = false; message(F("ERR prise d'origine interrompue")); }
  poignetCible = poignetMesure;
  if (asservi) appliquerServos();
}
float a_freinage(uint8_t i) { return axe[i].vitesse * axe[i].vitesse / (2 * ACCEL[i] * PAS_PAR_DEGRE[i]); }

// Les deux axes vont vers leur butée à la même vitesse : θ1 + θ4 reste constant,
// le parallélogramme ne peut donc pas s'écraser, quelle que soit la position de départ.
void suivreOrigine() {
  if (!origineEnCours) return;
  for (uint8_t i = 0; i < 2; i++) {
    if (!butee[i] && finDeCourse(i)) { butee[i] = true; axe[i].vitesse = 0; }
    if (!butee[i] && labs(axe[i].position - departOrigine[i]) > COURSE_ORIGINE * PAS_PAR_DEGRE[i]) {
      origineEnCours = false;
      for (uint8_t k = 0; k < 2; k++) { axe[k].vitesse = 0; axe[k].cible = axe[k].position; }
      message(F("ERR fin de course introuvable : verifier SENS et le cablage"));
      return;
    }
  }
  if (butee[0] && butee[1]) {
    for (uint8_t i = 0; i < 2; i++) {
      axe[i].position = axe[i].cible = lround(angleButee[i] * PAS_PAR_DEGRE[i]);
      axe[i].vitesse = 0;
    }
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
  float t1, t4, t3, g;
  if (strncmp(ligne, "MOVE", 4) == 0) {
    if (!origineFaite) { message(F("ERR faire HOME avant MOVE")); return; }
    if (!champ("T1=", t1) || !champ("T4=", t4) || !champ("T3=", t3) || !champ("G=", g)) { message(F("ERR MOVE incomplet")); return; }
    // Dernière barrière : le PC contrôle déjà la pose, la carte refuse l'aberrant
    if (t1 < angleButee[0] - 0.5 || t1 > 76 || t4 > angleButee[1] + 0.5 || t4 < -76 || fabs(t1 + t4) > 69) { message(F("ERR consigne hors limites")); return; }
    axe[0].cible = lround(t1 * PAS_PAR_DEGRE[0]);
    axe[1].cible = lround(t4 * PAS_PAR_DEGRE[1]);
    poignetCible = constrain(t3, -120, 120);
    pinceCible = constrain(g, 10, 26);
    asservi = true;
  } else if (strncmp(ligne, "STOP", 4) == 0) {
    arreter();
  } else if (strncmp(ligne, "HOME", 4) == 0) {
    if (!champ("T1=", t1) || !champ("T4=", t4)) { message(F("ERR HOME incomplet")); return; }
    angleButee[0] = t1; angleButee[1] = t4;
    for (uint8_t i = 0; i < 2; i++) { butee[i] = false; departOrigine[i] = axe[i].position; }
    origineFaite = false;
    origineEnCours = true;
    message(F("INFO prise d'origine"));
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
  char a[10], b[10], c[10], d[8];
  dtostrf(angle(0), 0, 2, a); dtostrf(angle(1), 0, 2, b);
  dtostrf(poignetMesure, 0, 1, c); dtostrf(pinceMesure, 0, 1, d);
  nSortie = snprintf(sortie, sizeof(sortie), "T1:%s T4:%s T3:%s G:%s R:%d F:%d\n", a, b, c, d,
                     origineFaite ? 1 : 0, (finDeCourse(0) ? 1 : 0) | (finDeCourse(1) ? 2 : 0));
  iSortie = 0;
}

void setup() {
  Serial.begin(115200);
  for (uint8_t i = 0; i < 2; i++) {
    pinMode(PIN_PAS[i], OUTPUT); pinMode(PIN_DIR[i], OUTPUT); pinMode(PIN_FC[i], INPUT_PULLUP);
  }
  pinMode(PIN_ACTIVATION, OUTPUT);
  digitalWrite(PIN_ACTIVATION, LOW);
#if AX_PRESENT
  if (AX_PIN_SENS >= 0) pinMode(AX_PIN_SENS, OUTPUT);
  Serial1.begin(AX_DEBIT);
  delay(300);
  axEcrire16(AX_PINCE, 34, PINCE_COUPLE);
  axEcrire16(AX_POIGNET, 32, AX_VITESSE);
  axEcrire16(AX_PINCE, 32, AX_VITESSE);
  message(F("INFO E-GUARD pret, faire HOME"));
#else
  message(F("INFO E-GUARD pret sans AX-12A (carte sans Serial1), faire HOME"));
#endif
}

void loop() {
  static unsigned long tVitesse = 0, tServo = 0, tTelemetrie = 0;
  unsigned long maintenant = millis();
  lireSerie();
  avancerMoteur(0);
  avancerMoteur(1);
  suivreOrigine();

  if (maintenant - tVitesse >= 5) {
    float dt = (maintenant - tVitesse) / 1000.0;
    tVitesse = maintenant;
    regulerVitesse(0, min(dt, 0.02f));
    regulerVitesse(1, min(dt, 0.02f));
  }
  if (maintenant - tServo >= 25) {
    static uint8_t tour = 0;
    tServo = maintenant;
#if AX_PRESENT
    tour = (tour + 1) % 4;
    if (!axRepond[0]) poignetMesure = poignetCible;
    if (!axRepond[1]) pinceMesure = pinceCible;
    if (tour % 2 == 0) { if (asservi) appliquerServos(); }
    else axDemanderPosition(tour == 1 ? AX_POIGNET : AX_PINCE);
#else
    poignetMesure = poignetCible;
    pinceMesure = pinceCible;
#endif
  }
#if AX_PRESENT
  axLireReponse();
#endif
  if (maintenant - tTelemetrie >= 40) { tTelemetrie = maintenant; preparerTelemetrie(); }
  // Envoi par petits morceaux : une ligne complète bloquerait les moteurs
  while (iSortie < nSortie && Serial.availableForWrite() > 0) Serial.write(sortie[iSortie++]);
}
