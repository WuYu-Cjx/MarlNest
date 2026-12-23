<div align="center">

<img src="../../assets/readme/icon.png" width="168" alt="Icône de l'application Marl Nest" />

<h1>Marl Nest</h1>

<p><strong>Plusieurs modèles d'IA. Une équipe. Une réponse.</strong></p>

<p>Réunissez vos modèles dans un seul groupe : rôle et nom pour chacun, un travail partagé comme entre collègues, et une secrétaire qui en tire une réponse unique. Données et clés restent chez vous.</p>

<p>
  <img src="../../assets/readme/badge-license.svg" height="26" alt="Licence : AGPL-3.0-only" />
  <img src="../../assets/readme/badge-data.svg" height="26" alt="Données : locales d'abord" />
  <img src="../../assets/readme/badge-platform.svg" height="26" alt="Plateforme : Windows x64" />
  <img src="../../assets/readme/badge-runtime.svg" height="26" alt="Moteur : Electron 33" />
  <img src="../../assets/readme/badge-languages.svg" height="26" alt="Langues de l'interface : 19, dont l'écriture de droite à gauche" />
</p>

<p>
  <a href="../../README.md">简体中文</a> · <a href="zh-TW.md">繁體中文</a> · <a href="en.md">English</a> · <a href="ja.md">日本語</a> · <a href="ko.md">한국어</a> · <a href="de.md">Deutsch</a> · <strong>Français</strong> · <a href="es.md">Español</a> · <a href="pt-BR.md">Português (Brasil)</a> · <a href="it.md">Italiano</a> · <a href="ru.md">Русский</a> · <a href="ar.md">العربية</a> · <a href="hi.md">हिन्दी</a> · <a href="id.md">Bahasa Indonesia</a> · <a href="tr.md">Türkçe</a> · <a href="vi.md">Tiếng Việt</a> · <a href="th.md">ไทย</a> · <a href="pl.md">Polski</a> · <a href="nl.md">Nederlands</a>
</p>

<img src="../../assets/readme/rule.svg" width="420" alt="" />

</div>

## C'est quoi

Marl Nest est une application de bureau pour Windows. Connectez les modèles que vous utilisez déjà, créez-leur des membres — un même modèle peut jouer plusieurs personnes sur des rôles différents —, formez des groupes d'équipe et désignez une secrétaire.

- **Discussion individuelle** : parlez à n'importe quel modèle à tout moment ; une réponse peut citer un message, et la citation entre dans le contexte du modèle.
- **Groupes d'équipe** : sans @, chaque membre parle à tour de rôle ; avec un @, seul le membre cité répond. Les tâches confiées arrivent au tableau des tâches et la secrétaire résume le résultat.
- **Membres et rôles** : rôles prédéfinis et rôles personnalisés ; chaque membre a son propre prompt, sa mémoire et ses compétences.
- **Accès aux modèles** : préréglages pour OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Doubao (Volcengine Ark), MiniMax, SiliconFlow, xAI Grok et Ollama, plus tout point d'accès compatible OpenAI ; prix et fenêtre de contexte réglables par modèle.
- **Pièces jointes et compétences** : envoyer fichiers, images et vidéos depuis n'importe quelle conversation ; un membre peut recevoir des packs de compétences (`SKILL.md` et fichiers de référence). L'import exige une confirmation des risques et les scripts ne sont jamais exécutés.
- **Mémoire et tâches planifiées** : les membres retiennent ce que vous leur avez dit ; une tâche planifiée écrit à l'heure dite dans la conversation choisie et prévient de la consommation de tokens avant sa création ou son activation.
- **Tableau de bord et limites** : tokens, coût, latence et volume de tâches en graphiques ; plafonds d'usage avec confirmation à 10 % restants et arrêt net à l'approche du plafond.
- **Fenêtre flottante** : une mini-fenêtre toujours au premier plan affiche l'usage et le reste, et permet de choisir une conversation, de @ mentionner un membre et d'envoyer un message.
- **Local d'abord** : conversations et usage vivent dans une base SQLite locale ; les clés API sont chiffrées par le stockage sécurisé du système, restent dans le processus principal et ne s'affichent que par leurs derniers caractères ; thèmes clair et sombre, et 19 langues d'interface dont l'arabe de droite à gauche.

> Pas de compte, pas de serveur relais : les requêtes partent directement de votre ordinateur vers le fournisseur que vous avez configuré.

## Télécharger et lancer

**Programme d'installation** : récupérez l'installateur Windows (Windows 10 / 11, x64) dans [Releases](../../releases).

**Depuis les sources** (Node.js 20 ou plus récent) :

```bash
npm install
npm run dev      # mode développement
npm run build    # compiler main, preload et renderer
npm run dist     # générer l'installateur Windows
```

Les autres scripts sont dans [package.json](../../package.json) ; l'empaquetage et les vérifications dans [docs/SMOKE.md](../SMOKE.md).

## Licence

L'édition communautaire est publiée sous **AGPL-3.0-only** ; le texte complet est dans [LICENSE](../../LICENSE). Vous pouvez l'utiliser, la modifier et la redistribuer librement ; si vous la modifiez et la mettez à disposition sur un réseau, vous devez publier le code source correspondant sous AGPL également.

L'édition Entreprise est un ensemble payant distinct, proposé sous **licence commerciale** sans publication du code source. Elle ne change rien au contenu de l'édition communautaire.

Pour la licence commerciale, l'usage de la marque ou un partenariat, contactez les mainteneurs.

Avant de contribuer, lisez [CONTRIBUTING.md](../../CONTRIBUTING.md) et signez [CLA.md](../../CLA.md). L'usage du nom et de l'icône Marl Nest est régi par [TRADEMARK.md](../../TRADEMARK.md), les composants tiers par [NOTICE.md](../../NOTICE.md).

## Contribuer

- Signaler un problème ou une idée dans une Issue, avec la version et les étapes de reproduction
- Forker le dépôt, travailler sur une branche et ouvrir une Pull Request
- Signer la CLA pour une première contribution ; la procédure est dans CONTRIBUTING.md
- Avant de soumettre : `npm run typecheck`, `npm run lint`, `npm run lint:no-emoji`, `npm run i18n:check` et `npm test`

<div align="center">

<img src="../../assets/readme/rule.svg" width="260" alt="" />

<p><sub>Marl Nest · Plusieurs modèles d'IA. Une équipe. Une réponse.</sub></p>

</div>
