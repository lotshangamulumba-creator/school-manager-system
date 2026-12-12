# MonPilot School ERP - Complexe Scolaire Privé CEMINACE (Brazzaville)

Plateforme centralisée de gestion scolaire, calculs officiels des moyennes pondérées selon le système éducatif du Congo-Brazzaville, saisie des notes et édition des bulletins officiels en PDF.

---

## 🚀 Démarrage Rapide sur votre Ordinateur

### 1. Prérequis
- Avoir installé **Node.js 24** (version requise pour le backend Finance et son pilote SQLite) depuis [nodejs.org](https://nodejs.org).

### 2. Lancement en un clic (Windows)
1. Décompressez le fichier ZIP dans un dossier sur votre ordinateur.
2. Double-cliquez sur le fichier **`demarrer.bat`**.
   - Le script installera automatiquement les dépendances au premier lancement.
   - Votre navigateur ouvrira automatiquement **`http://localhost:3000`**.

### 3. Lancement sous macOS ou Linux
Ouvrez un terminal dans le dossier décompressé et exécutez :
```bash
chmod +x demarrer.sh
./demarrer.sh
```

### 4. Lancement manuel par commandes (tous systèmes)
Dans votre terminal :
```bash
# 1. Installer les dépendances
npm install

# 2. Démarrer le serveur
npm run dev
```
Puis ouvrez votre navigateur à l'adresse : **`http://localhost:3000`**

Pour vérifier le build et le démarrage de production en local :

```bash
npm run build
npm start
```

`npm start` démarre toujours le serveur compilé dans `dist` en mode production; il ne lance pas Vite. Le serveur utilise `PORT` si cette variable est définie, et `3000` sinon.

## Déploiement pilote sur Railway

MonPilot peut être déployé comme un seul service Node.js : Express sert l'API, le build React/Vite et le contrôle `/api/health`. Les personnes invitées utilisent simplement l'URL HTTPS Railway depuis leur navigateur, sur ordinateur ou téléphone.

### Configuration du service

1. Connectez le dépôt GitHub à Railway et choisissez la branche à déployer.
2. Utilisez `npm run build` comme commande de build et `npm start` comme commande de démarrage. `npm start` définit `NODE_ENV=production` avant de charger le serveur compilé.
3. Créez un volume persistant et montez-le sur `/data`.
4. Ajoutez les variables suivantes dans les variables du service Railway :

   ```env
   NODE_ENV=production
   DATA_DIR=/data
   DATABASE_FILE=/data/monpilot-test.json
   FINANCE_DATABASE_FILE=/data/monpilot-finance.sqlite
   JWT_SECRET=<secret-long-aleatoire>
   LICENSE_PUBLIC_KEY=<cle-publique-Ed25519-avec-retours-a-la-ligne-\n>
   SEED_ADMIN_EMAIL=<email-administrateur>
   SEED_ADMIN_PASSWORD=<mot-de-passe-initial-unique>
   SEED_DEMO_DATA=false
   ```

   Railway fournit `PORT`; laissez la plateforme le définir. Le serveur écoute sur `0.0.0.0` et utilise `PORT` automatiquement.
5. Configurez le health check Railway sur **`/api/health`**. L'endpoint répond `200` lorsque la base est chargée et `503` si son état en mémoire est incomplet. Il ne renvoie ni nom d'établissement ni données personnelles.
6. Utilisez Node.js 24 (`engines.node` impose `>=24 <25`; vous pouvez aussi définir `NODE_VERSION=24`) et gardez le volume `/data` monté en permanence : il contient la base JSON, la base Finance SQLite et les sauvegardes de migration. SQLite utilise `better-sqlite3`, qui nécessite son addon natif. Si npm bloque les scripts d’installation non approuvés, approuvez uniquement ce paquet avec `npm install-scripts approve better-sqlite3` et incluez la politique générée dans le dépôt; ne donnez pas une approbation globale à tous les scripts. Vérifiez dans le journal de build que l’installation native s’exécute. Si aucun binaire précompilé ne convient à l’image, l’image de build doit fournir Python, make et un compilateur C/C++. Configurez exactement une instance applicative : la base JSON et le ledger SQLite résident sur un volume partagé et ne sont pas conçus pour plusieurs processus applicatifs concurrents. Chaque démarrage avec un fichier de base absent initialise une nouvelle école et exige `SEED_ADMIN_PASSWORD` en production. Une fois la base créée, les variables de seed ne recréent pas les comptes existants.

### Demandes EduSoft Worldwide

L'API reçoit les demandes par `POST /api/edusoft/contact` en JSON (`name`, `email`, `school`, `role`, `message`) et les transmet à `lotshanga.mulumba@gmail.com`. Pour activer l'envoi dans Railway :

1. Créez une clé API Resend et vérifiez le domaine d'envoi auprès du fournisseur.
2. Ajoutez `RESEND_API_KEY` et `EDUSOFT_EMAIL_FROM` aux variables du service Railway. `EDUSOFT_EMAIL_FROM` doit utiliser une adresse du domaine vérifié.
3. Enregistrez les variables et redéployez le service depuis Railway.

Le chemin par défaut reste `database/ceminace_data.json` pour une utilisation locale. `DATA_DIR` détermine le dossier de données par défaut; `DATABASE_FILE` et `FINANCE_DATABASE_FILE` peuvent fixer des chemins absolus distincts. Sur Railway, montez le volume persistant sur `/data` et placez les deux fichiers sur ce volume. Les migrations JSON créent d'abord une copie horodatée de la base existante sous `DATA_DIR/backups/`; conservez le volume pour permettre une restauration. N'utilisez pas le disque éphémère du conteneur pour ces fichiers. Préparez une base pilote avec les données voulues avant d'envoyer l'URL aux testeurs; le nom de fichier ne détermine pas l'établissement contenu.

La clé privée de signature des licences doit rester dans l'environnement d'émission hors ligne. Seule la clé publique est configurée dans Railway. Pour une nouvelle base, créez une licence pour son `schoolId` après le premier démarrage.

---

## 🔑 Initialisation des comptes

Les mots de passe ne sont pas inclus dans le code ni dans la documentation. Avant une
première initialisation, copiez `.env.example` vers `.env` et définissez au minimum
`JWT_SECRET` et `LICENSE_PUBLIC_KEY` avec des valeurs appropriées. Les variables
`SEED_ADMIN_EMAIL` et `SEED_ADMIN_PASSWORD` définissent le compte administrateur initial
uniquement lorsqu’une nouvelle base est créée. Les enseignants et élèves d’exemple CEMINACE
ne sont ajoutés que si `SEED_DEMO_DATA=true`; leur mot de passe est alors contrôlé par
`SEED_TEACHER_PASSWORD`. En développement, les mots de passe manquants sont générés et
affichés une seule fois dans la console du serveur.

## 🔐 Licences professionnelles

Chaque installation reçoit un identifiant d’école persistant. Une licence Ed25519 signée
lie cet identifiant à l’établissement, à une offre (Trial, Standard ou Premium), à une période
mensuelle ou annuelle, ainsi qu’aux dates de début et d’expiration. Le backend vérifie la
signature et les dates pour chaque route ERP;
une licence absente, invalide ou expirée bloque les fonctions métier. L’authentification,
la consultation de l’état de licence et son installation restent accessibles pour permettre
le renouvellement. Les renouvellements et leur administrateur sont journalisés dans la base.
L’identifiant de l’école, la licence active et l’historique ne sont pas remplacés par une
restauration de sauvegarde d’un autre déploiement.

### Mise en service

1. Générez une paire Ed25519 dans un environnement sécurisé, **hors du dépôt** :
   ```powershell
   node scripts/generate-license-keypair.cjs "C:\secure\monpilot-license-issuer"
   ```
   Gardez `license-private.pem` uniquement dans l’environnement d’émission. Ne la déployez
   jamais sur le serveur de l’école. Le dossier `license-keys/` du dépôt est ignoré par Git.
2. Copiez le contenu de `license-public.pem` dans `LICENSE_PUBLIC_KEY` du `.env` du serveur
   (les retours à la ligne sont représentés par `\n`), puis redémarrez le serveur.
3. Connectez-vous avec le compte administrateur. L’écran de licence indique l’identifiant
   unique de l’école (`schoolId`). Transmettez cet identifiant et son nom exact à l’émetteur.
4. Sur l’environnement sécurisé qui détient la clé privée, créez un fichier de licence :
   ```powershell
   node scripts/issue-school-license.cjs --school-id ID_ECOLE --school-name "Nom de l’école" --plan annual --tier trial --starts-at 2026-11-29 --private-key "C:\secure\monpilot-license-issuer\license-private.pem" --out "C:\secure\school-trial.license.json"
   ```
   `--tier` accepte `trial` (100 élèves actifs), `standard` (500) ou `premium` (illimité);
   `--plan` détermine séparément la période mensuelle ou annuelle. La date d’expiration est
   calculée à partir de la date de début. Les anciennes licences sans `entitlement` restent
   valides et conservent le comportement illimité antérieur. L’outil refuse d’écraser un fichier existant.
5. Dans MonPilot, ouvrez **Licence**, collez le contenu JSON signé et installez-le. Le backend
   vérifie la signature, l’école ciblée et l’absence de rejeu avant d’enregistrer le document
   et l’historique de renouvellement.

Les licences sont émises hors ligne; le serveur utilise son horloge UTC pour l’expiration.
À l’atteinte du quota, le serveur refuse uniquement les créations/imports, réactivations et
restaurations qui dépasseraient la limite (`STUDENT_LIMIT_REACHED`). Les élèves comptabilisés
sont exclusivement ceux dont `statut === true`; consultations, notes existantes, bulletins
PDF et export de sauvegarde restent disponibles. La vérification est effectuée côté serveur.
Pour une exploitation professionnelle, synchronisez l’horloge du serveur et protégez la
clé publique, les sauvegardes et l’accès administrateur. Une licence ne doit pas être
considérée comme une protection contre le propriétaire ayant le contrôle total du serveur.

## 🏫 Déploiements personnalisés par établissement

MonPilot utilise une base de code et une installation isolée par école : chaque déploiement
possède son fichier de données, ses comptes, son identifiant `schoolId` et sa licence. Ce
mode évite les forks tout en empêchant une école d’accéder aux données d’une autre. La
version actuelle n’est pas un tenant partagé : ne mettez pas plusieurs écoles dans le même
fichier JSON et ne réutilisez pas une copie de la base d’une école pour en créer une autre.

Pour héberger chaque installation sur son propre serveur ou répertoire, configurez pour
chaque déploiement un `DATABASE_FILE` différent dans son `.env`. Le chemin relatif est
résolu depuis le dossier du projet :

```env
DATABASE_FILE=database/ecole-exemple.json
```

Au premier démarrage avec un chemin de base neuf, MonPilot initialise une base et un
identifiant d’école indépendants; créez ensuite les comptes et la licence de cette école.
Pour personnaliser l’installation, connectez-vous comme administrateur et ouvrez
**Établissement**. Vous pouvez y enregistrer le nom, les coordonnées, le logo PNG/JPEG,
la palette principale/secondaire/d’accentuation, la devise (slogan) et les signataires.
Ces paramètres sont sauvegardés dans la base de l’école, appliqués à l’interface et repris
sur les bulletins PDF. Les anciennes bases sont migrées automatiquement avec les valeurs
CEMINACE existantes, sans supprimer leurs données.

---

## 📋 Fonctionnalités Principales
- **Écran de Connexion Sécurisé** : Authentification JWT avec rôles RBAC.
- **Règles Officielles CEMINACE (Congo)** : Moyenne de devoirs + composition coefficientée x2.
- **Saisie de Notes** : Saisie individuelle ou saisie groupée par classe entière.
- **Édition PDF** : Génération de bulletins officiels individuels et combinés pour toute la classe.
- **Sauvegarde & Restauration** : Export JSON complet de la base de données et journal d'audit.
