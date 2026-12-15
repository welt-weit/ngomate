// What the generated pages say around the skills' own words, in each language. The skills' words come from
// the app's tables; this is the rest. Written by us, not yet read by native speakers.
export const LANGS = [
	{ code: 'en', label: 'English' },
	{ code: 'de', label: 'Deutsch' },
	{ code: 'es', label: 'Español' },
	{ code: 'fr', label: 'Français' },
	{ code: 'pt', label: 'Português' },
]

export const WORDS = {
	en: {
		languageLabel: 'Language',
		skills: 'Skills',
		connectors: 'Connectors',
		allSkills: 'All skills',
		getApp: 'Get NGOmate',
		download: 'Download the skill file',
		asks: 'What it asks you',
		atEnd: 'At the end you get a file called “{file}”.',
		atEndNext: 'At the end you get a file called “{file}”, and one next step: {next}',
		steps: 'What it does, step by step',
		know: 'What to know before you use it',
		draft: 'Whatever the model writes is a draft: you read it and change it before it counts.',
		share: 'Use it, change it, share it',
		shareText:
			'A skill is a plain text file in the open Agent Skills layout. The file below is exactly what NGOmate runs. In NGOmate, choose “Add a skill from a file”, and it shows you what the skill does before it is added. You can change the file, give it a new name and pass it on.',
		onGithub: 'on GitHub',
		listTitle: 'Skills: the work, one question at a time',
		unreviewed: 'This translation is a first version.',
		listLead:
			'A skill walks you through one piece of paperwork, a question at a time, by voice or typing, and keeps what you answer. They come with NGOmate, are plain files you can read, and run on your own computer. {count} come with the app today.',
		listDescription:
			'Guided skills that come with NGOmate: shape an idea, plan the work, build a budget, check whether you qualify. One plain question at a time, on your own computer.',
		yours: 'Yours, too',
		yoursText:
			'Say what you want help with and NGOmate drafts a skill for you to read and try before you keep it. Or add one someone gave you. Either way you see what it does, step by step, and the file word for word, before it is yours. Skills that touch law, money or safety are your responsibility: read them first.',
		languagesText:
			'The questions and buttons are in English, German, French, Spanish and Portuguese. The translations are first versions, and we are looking for native readers to check them.',
		step: {
			say: 'Tells you: {say}',
			ask: 'Asks: {ask}',
			pick: 'Asks you to choose: {ask} ({options})',
			pickEach: 'Asks you to choose for each item found: {ask} ({options})',
			read: 'Takes a document or web address from you: {ask}',
			fetch: 'Opens a web address: {ask}',
			find: 'Has the model list from your text: {what}',
			rows: 'Takes items one at a time ({columns})',
			compute: 'Adds up in the app, not by the model',
			write: 'Has the model write: {instructions}',
			check: 'Checks in the app, not by the model',
			keep: 'Gives you a file called {file}',
			keepNext: 'Gives you a file called {file} and offers: {next}',
			remind: 'Sets a reminder',
		},
		caution: {
			tools: 'It may use these tools and connectors: {tools}.',
			fetch: 'It opens web addresses.',
			model:
				'It sends what you give it to the model you chose, as your AI-use policy allows. Nothing leaves this computer otherwise.',
			reads: 'It reads your notes: {notes}.',
			leaves: 'It can keep its result as a note called {note}, only if you say so.',
		},
		conn: {
			title: 'Connectors',
			description:
				'What NGOmate can connect to today, and what we are still deciding. Anything that would change something asks you first.',
			lead: 'NGOmate works on its own. A connector adds something outside your computer when you choose it: a search, a folder, a shared team. Anything that would change something asks you first, and your AI-use policy decides what may be sent.',
			today: 'Works today',
			todayItems: [
				[
					'Any MCP server',
					'Connectors use the open Model Context Protocol, so any service that offers an MCP server can be connected, not only ones we chose. Access tokens are kept in your system’s keychain.',
				],
				[
					'A grant search',
					'Connect a search service and the ready-made task finds open funding calls that fit your organisation.',
				],
				[
					'A knowledge base',
					'A connector with a search_knowledge tool lets NGOmate look things up before it answers, naming the entries it used. Only your question is sent.',
				],
				[
					'Your team’s storage',
					'A team shares notes and tasks through a shared folder (Google Drive, OneDrive, Dropbox, Nextcloud or Syncthing), a Nextcloud or WebDAV folder, or an S3 bucket. Nothing goes through us.',
				],
			],
			planned: 'Planned, still being decided',
			plannedText:
				'We are still deciding which to build first, and we will check each service’s current terms before we build anything that talks to it. Where we can, we start with files you give NGOmate, which need nobody’s permission. None of these is in the app yet.',
			plannedItems: [
				[
					'WhatsApp',
					'An exported chat with its voice notes, read as a file. There is no open way into your live chats.',
				],
				[
					'KoboToolbox and ODK',
					'Their export files first; their programming interface later, with your own token.',
				],
				[
					'Google Drive and OneDrive',
					'Files you pick first; a connector with a folder chosen once, later.',
				],
				['Facebook pages', 'NGOmate drafts the post and the picture; you publish it by hand.'],
			],
			tell: 'Tell us which ones matter to you, as an',
			issue: 'issue on GitHub',
		},
	},
	de: {
		languageLabel: 'Sprache',
		skills: 'Fähigkeiten',
		connectors: 'Verbindungen',
		allSkills: 'Alle Fähigkeiten',
		getApp: 'NGOmate holen',
		download: 'Die Datei der Fähigkeit herunterladen',
		asks: 'Was sie dich fragt',
		atEnd: 'Am Ende bekommst du eine Datei namens „{file}“.',
		atEndNext: 'Am Ende bekommst du eine Datei namens „{file}“ und einen nächsten Schritt: {next}',
		steps: 'Was sie tut, Schritt für Schritt',
		know: 'Was du vor dem Benutzen wissen solltest',
		draft: 'Was das Modell schreibt, ist ein Entwurf: Du liest es und änderst es, bevor es zählt.',
		share: 'Benutzen, ändern, weitergeben',
		shareText:
			'Eine Fähigkeit ist eine einfache Textdatei im offenen Agent-Skills-Format. Die Datei unten ist genau das, was NGOmate ausführt. Wähle in NGOmate „Eine Fähigkeit aus einer Datei hinzufügen“, und es zeigt dir, was die Fähigkeit tut, bevor sie hinzugefügt wird. Du kannst die Datei ändern, ihr einen neuen Namen geben und sie weitergeben.',
		onGithub: 'auf GitHub',
		listTitle: 'Fähigkeiten: die Arbeit, Frage für Frage',
		unreviewed:
			'Diese Übersetzung ist eine erste Fassung und wurde noch nicht von Muttersprachlern geprüft. Wenn du helfen möchtest, schreib uns auf GitHub.',
		listLead:
			'Eine Fähigkeit führt dich durch ein Stück Papierarbeit, Frage für Frage, per Sprache oder Tippen, und behält, was du antwortest. Sie gehören zu NGOmate, sind einfache Dateien, die du lesen kannst, und laufen auf deinem eigenen Computer. {count} gehören heute zur App.',
		listDescription:
			'Geführte Fähigkeiten in NGOmate: eine Idee formen, die Arbeit planen, ein Budget aufstellen, prüfen, ob ihr infrage kommt. Eine einfache Frage nach der anderen, auf deinem eigenen Computer.',
		yours: 'Auch deine eigenen',
		yoursText:
			'Sag, wobei du Hilfe möchtest, und NGOmate entwirft eine Fähigkeit, die du liest und ausprobierst, bevor du sie behältst. Oder füge eine hinzu, die dir jemand gegeben hat. In beiden Fällen siehst du, was sie tut, Schritt für Schritt, und die Datei Wort für Wort, bevor sie dir gehört. Fähigkeiten zu Recht, Geld oder Sicherheit liegen in deiner Verantwortung: Lies sie zuerst.',
		languagesText:
			'Die Fragen und Schaltflächen gibt es auf Englisch, Deutsch, Französisch, Spanisch und Portugiesisch. Die Übersetzungen sind erste Fassungen, und wir suchen Muttersprachler, die sie prüfen.',
		step: {
			say: 'Sagt dir: {say}',
			ask: 'Fragt: {ask}',
			pick: 'Lässt dich wählen: {ask} ({options})',
			pickEach: 'Lässt dich für jeden gefundenen Punkt wählen: {ask} ({options})',
			read: 'Nimmt ein Dokument oder eine Webadresse von dir: {ask}',
			fetch: 'Öffnet eine Webadresse: {ask}',
			find: 'Lässt das Modell aus deinem Text auflisten: {what}',
			rows: 'Nimmt Punkte einzeln auf ({columns})',
			compute: 'Rechnet in der App, nicht im Modell',
			write: 'Lässt das Modell schreiben: {instructions}',
			check: 'Prüft in der App, nicht im Modell',
			keep: 'Gibt dir eine Datei namens {file}',
			keepNext: 'Gibt dir eine Datei namens {file} und bietet an: {next}',
			remind: 'Stellt eine Erinnerung ein',
		},
		caution: {
			tools: 'Sie darf diese Werkzeuge und Verbindungen nutzen: {tools}.',
			fetch: 'Sie öffnet Webadressen.',
			model:
				'Sie schickt, was du ihr gibst, an das Modell, das du gewählt hast, soweit deine KI-Regeln es erlauben. Sonst verlässt nichts diesen Computer.',
			reads: 'Sie liest deine Notizen: {notes}.',
			leaves: 'Sie kann ihr Ergebnis als Notiz namens {note} aufbewahren, nur wenn du es sagst.',
		},
		conn: {
			title: 'Verbindungen',
			description:
				'Womit sich NGOmate heute verbinden kann und was wir noch entscheiden. Alles, was etwas ändern würde, fragt dich vorher.',
			lead: 'NGOmate funktioniert allein. Eine Verbindung fügt etwas außerhalb deines Computers hinzu, wenn du es willst: eine Suche, einen Ordner, ein gemeinsames Team. Alles, was etwas ändern würde, fragt dich vorher, und deine KI-Regeln entscheiden, was gesendet werden darf.',
			today: 'Funktioniert heute',
			todayItems: [
				[
					'Jeder MCP-Server',
					'Verbindungen nutzen das offene Model Context Protocol. Jeder Dienst mit einem MCP-Server lässt sich verbinden, nicht nur die, die wir gewählt haben. Zugangsschlüssel liegen im Schlüsselbund deines Systems.',
				],
				[
					'Eine Fördersuche',
					'Verbinde einen Suchdienst, und die fertige Aufgabe findet offene Ausschreibungen, die zu deiner Organisation passen.',
				],
				[
					'Eine Wissensdatenbank',
					'Mit einer Verbindung, die ein Werkzeug search_knowledge hat, schlägt NGOmate nach, bevor es antwortet, und nennt die Einträge, die es benutzt hat. Nur deine Frage wird gesendet.',
				],
				[
					'Der Speicher deines Teams',
					'Ein Team teilt Notizen und Aufgaben über einen gemeinsamen Ordner (Google Drive, OneDrive, Dropbox, Nextcloud oder Syncthing), einen Nextcloud- oder WebDAV-Ordner oder einen S3-Bucket. Nichts läuft über uns.',
				],
			],
			planned: 'Geplant, noch nicht entschieden',
			plannedText:
				'Wir entscheiden noch, was wir zuerst bauen, und prüfen die aktuellen Bedingungen jedes Dienstes, bevor wir etwas bauen, das mit ihm spricht. Wo es geht, beginnen wir mit Dateien, die du NGOmate gibst und für die niemand eine Erlaubnis braucht. Nichts davon ist schon in der App.',
			plannedItems: [
				[
					'WhatsApp',
					'Ein exportierter Chat mit seinen Sprachnachrichten, als Datei gelesen. Einen offenen Weg in deine laufenden Chats gibt es nicht.',
				],
				[
					'KoboToolbox und ODK',
					'Zuerst ihre Exportdateien, später ihre Programmierschnittstelle mit deinem eigenen Zugangsschlüssel.',
				],
				[
					'Google Drive und OneDrive',
					'Zuerst Dateien, die du auswählst; später eine Verbindung mit einem einmal gewählten Ordner.',
				],
				[
					'Facebook-Seiten',
					'NGOmate entwirft den Beitrag und das Bild; du veröffentlichst ihn von Hand.',
				],
			],
			tell: 'Sag uns, welche dir wichtig sind, als',
			issue: 'Issue auf GitHub',
		},
	},
	es: {
		languageLabel: 'Idioma',
		skills: 'Habilidades',
		connectors: 'Conexiones',
		allSkills: 'Todas las habilidades',
		getApp: 'Obtener NGOmate',
		download: 'Descargar el archivo de la habilidad',
		asks: 'Qué te pregunta',
		atEnd: 'Al final recibes un archivo llamado «{file}».',
		atEndNext: 'Al final recibes un archivo llamado «{file}» y un siguiente paso: {next}',
		steps: 'Qué hace, paso a paso',
		know: 'Qué conviene saber antes de usarla',
		draft: 'Lo que escribe el modelo es un borrador: lo lees y lo cambias antes de que cuente.',
		share: 'Úsala, cámbiala, compártela',
		shareText:
			'Una habilidad es un archivo de texto sencillo en el formato abierto Agent Skills. El archivo de abajo es exactamente lo que ejecuta NGOmate. En NGOmate, elige «Añadir una habilidad desde un archivo» y te muestra lo que hace la habilidad antes de añadirla. Puedes cambiar el archivo, darle otro nombre y pasarlo a otros.',
		onGithub: 'en GitHub',
		listTitle: 'Habilidades: el trabajo, una pregunta a la vez',
		unreviewed:
			'Esta traducción es una primera versión y aún no la ha revisado una persona hablante nativa. Si quieres ayudar, escríbenos en GitHub.',
		listLead:
			'Una habilidad te acompaña en un trámite, una pregunta a la vez, por voz o escribiendo, y guarda lo que respondes. Vienen con NGOmate, son archivos sencillos que puedes leer y funcionan en tu propio ordenador. Hoy vienen {count} con la aplicación.',
		listDescription:
			'Habilidades guiadas que vienen con NGOmate: dar forma a una idea, planificar el trabajo, armar un presupuesto, ver si cumplen los requisitos. Una pregunta sencilla a la vez, en tu propio ordenador.',
		yours: 'También las tuyas',
		yoursText:
			'Di en qué quieres ayuda y NGOmate redacta una habilidad para que la leas y la pruebes antes de quedártela. O añade una que alguien te dio. En ambos casos ves lo que hace, paso a paso, y el archivo palabra por palabra, antes de que sea tuya. Las habilidades sobre leyes, dinero o seguridad son tu responsabilidad: léelas primero.',
		languagesText:
			'Las preguntas y los botones están en inglés, alemán, francés, español y portugués. Las traducciones son primeras versiones y buscamos hablantes nativos que las revisen.',
		step: {
			say: 'Te dice: {say}',
			ask: 'Pregunta: {ask}',
			pick: 'Te pide elegir: {ask} ({options})',
			pickEach: 'Te pide elegir para cada elemento encontrado: {ask} ({options})',
			read: 'Toma de ti un documento o una dirección web: {ask}',
			fetch: 'Abre una dirección web: {ask}',
			find: 'Hace que el modelo enumere de tu texto: {what}',
			rows: 'Toma los elementos de uno en uno ({columns})',
			compute: 'Suma en la aplicación, no el modelo',
			write: 'Hace que el modelo escriba: {instructions}',
			check: 'Comprueba en la aplicación, no el modelo',
			keep: 'Te da un archivo llamado {file}',
			keepNext: 'Te da un archivo llamado {file} y ofrece: {next}',
			remind: 'Pone un recordatorio',
		},
		caution: {
			tools: 'Puede usar estas herramientas y conexiones: {tools}.',
			fetch: 'Abre direcciones web.',
			model:
				'Envía lo que le das al modelo que elegiste, según lo que permita tu política de uso de IA. Si no, nada sale de este ordenador.',
			reads: 'Lee tus notas: {notes}.',
			leaves: 'Puede guardar su resultado como una nota llamada {note}, solo si tú lo dices.',
		},
		conn: {
			title: 'Conexiones',
			description:
				'Con qué puede conectarse NGOmate hoy y qué estamos decidiendo todavía. Todo lo que cambiaría algo te pregunta antes.',
			lead: 'NGOmate funciona por sí solo. Una conexión añade algo fuera de tu ordenador cuando tú lo eliges: una búsqueda, una carpeta, un equipo compartido. Todo lo que cambiaría algo te pregunta antes, y tu política de uso de IA decide qué se puede enviar.',
			today: 'Funciona hoy',
			todayItems: [
				[
					'Cualquier servidor MCP',
					'Las conexiones usan el Model Context Protocol abierto, así que se puede conectar cualquier servicio que ofrezca un servidor MCP, no solo los que elegimos. Las claves de acceso se guardan en el llavero de tu sistema.',
				],
				[
					'Una búsqueda de fondos',
					'Conecta un servicio de búsqueda y la tarea ya preparada encuentra convocatorias abiertas que encajan con tu organización.',
				],
				[
					'Una base de conocimiento',
					'Una conexión con una herramienta search_knowledge permite que NGOmate consulte antes de responder y nombre las entradas que usó. Solo se envía tu pregunta.',
				],
				[
					'El almacenamiento de tu equipo',
					'Un equipo comparte notas y tareas mediante una carpeta compartida (Google Drive, OneDrive, Dropbox, Nextcloud o Syncthing), una carpeta de Nextcloud o WebDAV, o un bucket S3. Nada pasa por nosotros.',
				],
			],
			planned: 'Previsto, aún por decidir',
			plannedText:
				'Todavía decidimos cuáles construir primero, y revisaremos las condiciones actuales de cada servicio antes de construir algo que hable con él. Donde se pueda, empezamos con archivos que tú le das a NGOmate, que no necesitan permiso de nadie. Ninguno está aún en la aplicación.',
			plannedItems: [
				[
					'WhatsApp',
					'Un chat exportado con sus notas de voz, leído como archivo. No hay una vía abierta a tus chats en vivo.',
				],
				[
					'KoboToolbox y ODK',
					'Primero sus archivos de exportación; después su interfaz de programación, con tu propia clave.',
				],
				[
					'Google Drive y OneDrive',
					'Primero los archivos que eliges; después una conexión con una carpeta elegida una vez.',
				],
				[
					'Páginas de Facebook',
					'NGOmate redacta la publicación y la imagen; tú la publicas a mano.',
				],
			],
			tell: 'Dinos cuáles te importan, en una',
			issue: 'incidencia en GitHub',
		},
	},
	fr: {
		languageLabel: 'Langue',
		skills: 'Compétences',
		connectors: 'Connexions',
		allSkills: 'Toutes les compétences',
		getApp: 'Obtenir NGOmate',
		download: 'Télécharger le fichier de la compétence',
		asks: 'Ce qu’elle vous demande',
		atEnd: 'À la fin, vous obtenez un fichier nommé « {file} ».',
		atEndNext: 'À la fin, vous obtenez un fichier nommé « {file} » et une prochaine étape : {next}',
		steps: 'Ce qu’elle fait, étape par étape',
		know: 'Ce qu’il faut savoir avant de l’utiliser',
		draft:
			'Ce que le modèle écrit est un brouillon : vous le lisez et le changez avant qu’il compte.',
		share: 'L’utiliser, la changer, la partager',
		shareText:
			'Une compétence est un simple fichier texte au format ouvert Agent Skills. Le fichier ci-dessous est exactement ce que NGOmate exécute. Dans NGOmate, choisissez « Ajouter une compétence depuis un fichier » : il vous montre ce que fait la compétence avant de l’ajouter. Vous pouvez modifier le fichier, lui donner un autre nom et le transmettre.',
		onGithub: 'sur GitHub',
		listTitle: 'Compétences : le travail, une question à la fois',
		unreviewed:
			"Cette traduction est une première version et n'a pas encore été relue par une personne de langue maternelle. Si vous voulez aider, écrivez-nous sur GitHub.",
		listLead:
			'Une compétence vous accompagne dans une démarche, une question à la fois, à la voix ou au clavier, et garde ce que vous répondez. Elles sont fournies avec NGOmate, ce sont de simples fichiers que vous pouvez lire, et elles tournent sur votre propre ordinateur. {count} sont fournies avec l’application aujourd’hui.',
		listDescription:
			'Des compétences guidées fournies avec NGOmate : mettre une idée en forme, planifier le travail, établir un budget, vérifier si vous êtes éligibles. Une question simple à la fois, sur votre propre ordinateur.',
		yours: 'Les vôtres aussi',
		yoursText:
			'Dites ce pour quoi vous voulez de l’aide et NGOmate rédige une compétence que vous lisez et essayez avant de la garder. Ou ajoutez-en une que l’on vous a donnée. Dans les deux cas, vous voyez ce qu’elle fait, étape par étape, et le fichier mot pour mot, avant qu’elle soit à vous. Les compétences touchant au droit, à l’argent ou à la sécurité sont sous votre responsabilité : lisez-les d’abord.',
		languagesText:
			'Les questions et les boutons sont en anglais, allemand, français, espagnol et portugais. Les traductions sont des premières versions, et nous cherchons des locuteurs natifs pour les relire.',
		step: {
			say: 'Vous dit : {say}',
			ask: 'Demande : {ask}',
			pick: 'Vous fait choisir : {ask} ({options})',
			pickEach: 'Vous fait choisir pour chaque élément trouvé : {ask} ({options})',
			read: 'Prend de vous un document ou une adresse web : {ask}',
			fetch: 'Ouvre une adresse web : {ask}',
			find: 'Fait lister par le modèle à partir de votre texte : {what}',
			rows: 'Prend les éléments un par un ({columns})',
			compute: 'Additionne dans l’application, pas par le modèle',
			write: 'Fait écrire par le modèle : {instructions}',
			check: 'Vérifie dans l’application, pas par le modèle',
			keep: 'Vous donne un fichier nommé {file}',
			keepNext: 'Vous donne un fichier nommé {file} et propose : {next}',
			remind: 'Met un rappel',
		},
		caution: {
			tools: 'Elle peut utiliser ces outils et connexions : {tools}.',
			fetch: 'Elle ouvre des adresses web.',
			model:
				'Elle envoie ce que vous lui donnez au modèle que vous avez choisi, comme votre politique d’usage de l’IA le permet. Sinon rien ne quitte cet ordinateur.',
			reads: 'Elle lit vos notes : {notes}.',
			leaves:
				'Elle peut garder son résultat comme une note nommée {note}, seulement si vous le dites.',
		},
		conn: {
			title: 'Connexions',
			description:
				'À quoi NGOmate peut se connecter aujourd’hui, et ce que nous décidons encore. Tout ce qui changerait quelque chose vous le demande d’abord.',
			lead: 'NGOmate fonctionne seul. Une connexion ajoute quelque chose hors de votre ordinateur quand vous le choisissez : une recherche, un dossier, une équipe partagée. Tout ce qui changerait quelque chose vous le demande d’abord, et votre politique d’usage de l’IA décide ce qui peut être envoyé.',
			today: 'Fonctionne aujourd’hui',
			todayItems: [
				[
					'N’importe quel serveur MCP',
					'Les connexions utilisent le Model Context Protocol ouvert : tout service qui offre un serveur MCP peut être connecté, pas seulement ceux que nous avons choisis. Les clés d’accès sont gardées dans le trousseau de votre système.',
				],
				[
					'Une recherche de financements',
					'Connectez un service de recherche et la tâche prête à l’emploi trouve les appels ouverts qui conviennent à votre organisation.',
				],
				[
					'Une base de connaissances',
					'Une connexion avec un outil search_knowledge permet à NGOmate de chercher avant de répondre, en nommant les entrées utilisées. Seule votre question est envoyée.',
				],
				[
					'Le stockage de votre équipe',
					'Une équipe partage notes et tâches par un dossier partagé (Google Drive, OneDrive, Dropbox, Nextcloud ou Syncthing), un dossier Nextcloud ou WebDAV, ou un bucket S3. Rien ne passe par nous.',
				],
			],
			planned: 'Prévu, pas encore décidé',
			plannedText:
				'Nous décidons encore par lesquelles commencer, et nous vérifierons les conditions actuelles de chaque service avant de construire quoi que ce soit qui lui parle. Quand c’est possible, nous commençons par des fichiers que vous donnez à NGOmate, qui n’ont besoin de la permission de personne. Aucune n’est encore dans l’application.',
			plannedItems: [
				[
					'WhatsApp',
					'Une conversation exportée avec ses messages vocaux, lue comme un fichier. Il n’existe pas de voie ouverte vers vos conversations en cours.',
				],
				[
					'KoboToolbox et ODK',
					'D’abord leurs fichiers d’export ; plus tard leur interface de programmation, avec votre propre clé.',
				],
				[
					'Google Drive et OneDrive',
					'D’abord les fichiers que vous choisissez ; plus tard une connexion avec un dossier choisi une fois.',
				],
				['Pages Facebook', 'NGOmate rédige la publication et l’image ; vous la publiez à la main.'],
			],
			tell: 'Dites-nous lesquelles comptent pour vous, par une',
			issue: 'issue sur GitHub',
		},
	},
	pt: {
		languageLabel: 'Idioma',
		skills: 'Habilidades',
		connectors: 'Conexões',
		allSkills: 'Todas as habilidades',
		getApp: 'Obter o NGOmate',
		download: 'Baixar o arquivo da habilidade',
		asks: 'O que ela pergunta a você',
		atEnd: 'No fim você recebe um arquivo chamado «{file}».',
		atEndNext: 'No fim você recebe um arquivo chamado «{file}» e um próximo passo: {next}',
		steps: 'O que ela faz, passo a passo',
		know: 'O que saber antes de usar',
		draft: 'O que o modelo escreve é um rascunho: você lê e muda antes de valer.',
		share: 'Use, mude, compartilhe',
		shareText:
			'Uma habilidade é um arquivo de texto simples no formato aberto Agent Skills. O arquivo abaixo é exatamente o que o NGOmate executa. No NGOmate, escolha «Adicionar uma habilidade de um arquivo» e ele mostra o que a habilidade faz antes de adicioná-la. Você pode mudar o arquivo, dar outro nome e passar adiante.',
		onGithub: 'no GitHub',
		listTitle: 'Habilidades: o trabalho, uma pergunta de cada vez',
		unreviewed:
			'Esta tradução é uma primeira versão e ainda não foi lida por falantes nativos. Se você quiser ajudar, escreva para nós no GitHub.',
		listLead:
			'Uma habilidade leva você por uma parte da papelada, uma pergunta de cada vez, por voz ou digitando, e guarda o que você responde. Vêm com o NGOmate, são arquivos simples que você pode ler e funcionam no seu próprio computador. Hoje vêm {count} com o aplicativo.',
		listDescription:
			'Habilidades guiadas que vêm com o NGOmate: dar forma a uma ideia, planejar o trabalho, montar um orçamento, ver se vocês se qualificam. Uma pergunta simples de cada vez, no seu próprio computador.',
		yours: 'E as suas também',
		yoursText:
			'Diga em que você quer ajuda e o NGOmate escreve uma habilidade para você ler e experimentar antes de ficar com ela. Ou adicione uma que alguém lhe deu. Nos dois casos você vê o que ela faz, passo a passo, e o arquivo palavra por palavra, antes de ser sua. Habilidades sobre lei, dinheiro ou segurança são responsabilidade sua: leia-as primeiro.',
		languagesText:
			'As perguntas e os botões estão em inglês, alemão, francês, espanhol e português. As traduções são primeiras versões, e procuramos falantes nativos para revisá-las.',
		step: {
			say: 'Diz a você: {say}',
			ask: 'Pergunta: {ask}',
			pick: 'Pede que você escolha: {ask} ({options})',
			pickEach: 'Pede que você escolha para cada item encontrado: {ask} ({options})',
			read: 'Recebe de você um documento ou endereço da web: {ask}',
			fetch: 'Abre um endereço da web: {ask}',
			find: 'Faz o modelo listar do seu texto: {what}',
			rows: 'Recebe os itens um de cada vez ({columns})',
			compute: 'Soma no aplicativo, não pelo modelo',
			write: 'Faz o modelo escrever: {instructions}',
			check: 'Confere no aplicativo, não pelo modelo',
			keep: 'Dá a você um arquivo chamado {file}',
			keepNext: 'Dá a você um arquivo chamado {file} e oferece: {next}',
			remind: 'Cria um lembrete',
		},
		caution: {
			tools: 'Ela pode usar estas ferramentas e conexões: {tools}.',
			fetch: 'Ela abre endereços da web.',
			model:
				'Ela envia o que você dá ao modelo que você escolheu, como sua política de uso de IA permite. Fora isso, nada sai deste computador.',
			reads: 'Ela lê as suas notas: {notes}.',
			leaves: 'Ela pode guardar o resultado como uma nota chamada {note}, só se você disser.',
		},
		conn: {
			title: 'Conexões',
			description:
				'Com o que o NGOmate pode se conectar hoje e o que ainda estamos decidindo. Tudo o que mudaria alguma coisa pergunta a você antes.',
			lead: 'O NGOmate funciona sozinho. Uma conexão acrescenta algo fora do seu computador quando você escolhe: uma busca, uma pasta, uma equipe compartilhada. Tudo o que mudaria alguma coisa pergunta a você antes, e sua política de uso de IA decide o que pode ser enviado.',
			today: 'Funciona hoje',
			todayItems: [
				[
					'Qualquer servidor MCP',
					'As conexões usam o Model Context Protocol aberto, então qualquer serviço que ofereça um servidor MCP pode ser conectado, não só os que escolhemos. As chaves de acesso ficam no chaveiro do seu sistema.',
				],
				[
					'Uma busca de financiamentos',
					'Conecte um serviço de busca e a tarefa pronta encontra editais abertos que combinam com a sua organização.',
				],
				[
					'Uma base de conhecimento',
					'Uma conexão com uma ferramenta search_knowledge deixa o NGOmate consultar antes de responder, citando as entradas que usou. Só a sua pergunta é enviada.',
				],
				[
					'O armazenamento da sua equipe',
					'Uma equipe compartilha notas e tarefas por uma pasta compartilhada (Google Drive, OneDrive, Dropbox, Nextcloud ou Syncthing), uma pasta Nextcloud ou WebDAV, ou um bucket S3. Nada passa por nós.',
				],
			],
			planned: 'Planejado, ainda por decidir',
			plannedText:
				'Ainda estamos decidindo quais construir primeiro, e vamos conferir os termos atuais de cada serviço antes de construir algo que fale com ele. Onde der, começamos com arquivos que você dá ao NGOmate, que não precisam da permissão de ninguém. Nenhuma está ainda no aplicativo.',
			plannedItems: [
				[
					'WhatsApp',
					'Uma conversa exportada com as mensagens de voz, lida como arquivo. Não há caminho aberto para as suas conversas ao vivo.',
				],
				[
					'KoboToolbox e ODK',
					'Primeiro os arquivos de exportação; depois a interface de programação, com a sua própria chave.',
				],
				[
					'Google Drive e OneDrive',
					'Primeiro arquivos que você escolhe; depois uma conexão com uma pasta escolhida uma vez.',
				],
				['Páginas do Facebook', 'O NGOmate escreve a publicação e a imagem; você publica à mão.'],
			],
			tell: 'Diga quais importam para você, numa',
			issue: 'issue no GitHub',
		},
	},
}
