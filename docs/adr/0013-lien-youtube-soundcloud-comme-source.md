# 0013 - Lien YouTube ou SoundCloud : une source, jamais une extraction

- Statut : proposé
- Date : 2026-12-19
- Ticket : SCRUM-236 (SCRUM-285, SCRUM-286, SCRUM-287)

Ce document n'est pas un avis juridique. Il résume ce que disent les textes lus à la date indiquée, pour fonder un choix technique. En cas de doute, un juriste doit trancher.

## Contexte

Un joueur voudrait proposer un son en collant un lien YouTube ou SoundCloud, et que le serveur en extraie l'audio. Il faut savoir si c'est permis avant de l'implémenter (SCRUM-286).

Textes consultés le 2026-12-19 :

- Conditions d'utilisation de YouTube, version du 9 janvier 2026 (https://www.youtube.com/t/terms, lue en français). Section « Autorisations et restrictions » : le contenu peut être regardé ou écouté « pour votre usage personnel et non commercial ». Il est interdit d'« accéder à, reproduire, télécharger, distribuer, transmettre [...] » le contenu, sauf « (a) tel que permis explicitement par le Service » ou « (b) avec autorisation écrite préalable de YouTube ». L'accès « par le biais de procédés automatisés (tels que les robots, botnets ou scrapers) » est aussi interdit, sauf moteurs de recherche publics.
- Politiques pour les développeurs de l'API YouTube (https://developers.google.com/youtube/terms/developer-policies-guide, sans date affichée) : à ne pas faire, « Offer users the ability to download or separate audio tracks » et « Using YouTube's API to separate or isolate video or audio components from a video », avec comme exemple un service qui offre des fichiers mp3 de l'audio d'une vidéo.
- Conditions d'utilisation de l'API SoundCloud (https://developers.soundcloud.com/docs/api/terms-of-use, en vigueur le 30 mars 2024 d'après le résumé de la page) : « You must not use the SoundCloud API to rip, capture, or copy any User Content from any part of the SoundCloud platform », « You must not use the SoundCloud API for any so-called stream ripping, stream capture or similar applications designed to make permanent copies of User Content », et l'appli ne doit pas inclure de fonction d'enregistrement ou de téléchargement du contenu (section « Caching and Downloading »), même si l'auteur autorise le téléchargement sur SoundCloud.

Non lu : les conditions d'utilisation générales de SoundCloud (https://soundcloud.com/terms-of-use), dont la page ne s'affiche pas sans navigateur compatible. Les conditions de l'API ne couvrent que l'usage de l'API, pas un accès direct aux pages.

## Décision

- Pas d'extraction ni de téléchargement côté serveur (SCRUM-286 non retenue). Les textes lus interdisent de télécharger le contenu YouTube sans autorisation explicite, ainsi que l'accès automatisé, et l'API SoundCloud interdit de copier son contenu.
- Le lien sert de source à une proposition (SCRUM-287). Le joueur fournit son propre extrait audio et, en option, le lien d'origine, dans le champ `source` de `SoundSubmission` (texte libre jusqu'ici).
- Le serveur ne télécharge ni n'appelle jamais ce lien. Il le valide seulement : une source qui ressemble à une URL doit être en https, sans identifiants, sur `youtube.com`, `youtu.be`, `soundcloud.com`, `snd.sc` ou un sous-domaine de ces noms (`src/modules/submissions/source-link.ts`). Une source en texte libre reste acceptée.
- L'admin voit le lien cliquable (nouvel onglet, `rel="noopener noreferrer"`) et décide en écoutant l'extrait.

## Alternatives écartées

- Extraction côté serveur (outil de type yt-dlp) : contraire aux clauses citées, et fragile.
- API officielle YouTube ou SoundCloud pour récupérer l'audio : leurs politiques interdisent justement de séparer ou copier l'audio.
- Lien accepté sans contrôle : permet des liens `http`, `javascript:` ou vers n'importe quel site dans l'interface admin.

## Conséquences

- Le joueur doit lui-même fournir un extrait audio qu'il a le droit de proposer ; le lien ne prouve pas ce droit, c'est à l'admin d'apprécier.
- Les propositions déjà enregistrées avec une URL hors liste restent lisibles ; le front ne les rend cliquables que si c'est un lien https.
- Si les conditions de ces services changent ou si une autorisation écrite est obtenue, la décision est à rouvrir.
