# Translating NGOmate

The words of the app live here, one file per language: `de.po`, `fr.po`, `es.po`, `pt.po`. You do not need to
know how to program, and you do not need to install anything but a free editor for `.po` files:
[Poedit](https://poedit.net) works on Windows, Mac and Linux.

A few words you will meet:

- A **`.po` file** is a list of English sentences, each with room for your translation under it.
- A **placeholder** is a word in curly brackets, such as `{name}` or `{count}`. The app fills it in, so keep it
  exactly as it is.
- **Fuzzy** (Poedit calls it *Needs work*) means a native speaker has not read the line yet.

## The short way: add your language and try it

1. Download the app from the [releases page](https://github.com/welt-weit/ngomate/releases/latest) and open it.
2. Download [`template.pot`](https://github.com/welt-weit/ngomate/blob/main/packages/ui/locales/template.pot)
   (the empty list), open it in Poedit and choose **New translation**. Pick your language.
   To improve a language that is already here, open its `.po` file instead.
3. Translate. A line you leave empty shows in English, so you can do a little at a time.
4. Save the file as `<code>.po`, with the short code of the language: `sw.po` for Swahili, `pt-BR.po` for
   Brazilian Portuguese.
5. In the app, on the first screen next to the language list, or under **Built-in tools** in the box *Your
   language*, choose **Add a language** and pick the file. The app speaks the language at once, keeps a copy
   in its `languages` folder next to your notes, and offers it again every time it starts. Putting a `.po` file
   into that folder by hand does the same on the next start. Adding the same language again replaces the file
   you added before.
6. To share it, open an issue on the project's
   [GitHub page](https://github.com/welt-weit/ngomate/issues) and attach the `.po` file. You need a free GitHub
   account for that; if you cannot make one, ask the person who gave you the app to send it for you. The
   project does not take pull requests for now.

Header lines help. In Poedit they are under *Catalog → Properties → Custom headers*; in any text editor
they are lines near the top of the file:

- `X-Native-Name:` the name of the language in its own words, such as `Kiswahili`. Without it the list shows only
  the code.
- `X-Direction: rtl` for a language written from right to left, such as Arabic or Urdu. Without it the app is
  laid out left to right.
- `Language:` the code, if the file name does not say it (`messages.po`).
- `X-Author:` your name or your group's, `X-License:` the licence you give the file (we ask for `CC0-1.0` or `MIT`, so it can be built into the app), and `X-Reviewed-By:` the name of a native speaker who has read the whole file. After **Add a language** the app shows these, and says "Not read by a native speaker yet" when there is no reader.

A file with the code of a built-in language (`de.po`) is laid over the built-in words, so you can mend a few
lines and leave the rest. The exception is the wording of the cards that ask before something leaves the computer, the question before a tool changes something, and the names of the data classes: for a built-in language (and a regional file on top of it) those stay as the app has them, so a file from outside can never make "Send" say something else. If one of them is wrong, say so in an issue. A language the app has no words for yet takes these lines from your file. A regional file such as `pt-BR.po` only needs the lines that differ from `pt`. Lines
left empty, and sentences whose placeholders differ from the English, show in English. A file may be up to
1 MB.

## Improve a language that is here

1. Open the file for your language in Poedit (for example `de.po`).
2. Go through the list. The English sentence is on top, your translation goes below it.
3. Keep every placeholder exactly as it is.
4. When you have read a line and it sounds natural, confirm it so the *Needs work* mark goes away.
5. Save, and share the file as in step 6 above.

## Good to know

- **Write the way people speak.** Short, plain sentences. The people using the app are community leaders, not
  engineers: say "send" and "save", not "transmit" and "persist".
- **Use the same word for the same thing** everywhere: *connector*, *model server*, *policy*, *job*.
- **One thing may need two sentences.** For a count we have two English sentences, `{count} tool` and
  `{count} tools`. Translate each, and use the form your language needs for one and for many. Do not use
  Poedit's plural forms: the app does not read them.
- **The product name is never translated:** it is "Action Network Worldwide", and "NGOmate".
- Do not add formatting or links that are not in the English.
- **The same word in two places.** Some lines show a **context** above the sentence in Poedit (for example
  `policy`). The same English word can need two translations: "Open" as the name of a policy is not "Open" on a
  button. Translate the line for the context it names.

## For people who work with a copy of the project

This part needs [Node.js](https://nodejs.org) and a copy of the project (`git clone`, then `yarn install` once,
and run the commands in the project's main folder).

Start a language with every sentence, empty:

```
yarn words:new sw Kiswahili
```

Give the code and the name written in that language, in quotes if it has spaces. For a language written from
right to left add `rtl` at the end. This makes `packages/ui/locales/sw.po` with the header lines already in
place. Translate it, then:

```
yarn words:check
```

`words:check` tells you about a missing or changed placeholder, a sentence written twice, and a sentence the app
does not know (run `yarn words:extract` first if you added one). It also prints a note about sentences the app
no longer names in its code; that number is long and is not your concern. The check makes no changes.

`yarn words:build` is only for the people who build the app: it puts a finished language into the app itself.
You do not need it to try your file, because **Add a language** reads the `.po` file directly. If you cannot run
any of this, attach just the `.po` file to an issue: someone else can build it.

### When the code changes

A developer who adds a sentence runs `yarn words:extract`, which adds it, empty, to every language file and keeps
what is translated. Then `yarn words:build` makes the table the app reads. Both files are committed.
