# Translating NGOmate

The words of the app live here, one file per language: `de.po`, `fr.po`, `es.po`, `pt.po`. You do not need to
know how to program. Any `.po` editor opens them; [Poedit](https://poedit.net) is free and works on Windows,
Mac and Linux.

## Translate a language that is here

1. Open the file for your language in Poedit (for example `de.po`).
2. Go through the list. The English sentence is on top, your translation goes below it.
3. Keep every word in curly brackets, such as `{name}` or `{count}`, exactly as it is. The app fills them in.
4. Poedit marks a line **Needs work** (fuzzy) when a native speaker has not read it yet. When you have read a
   line and it sounds natural, confirm it so the mark goes away.
5. Save, and open an issue on the project's GitHub page with the file attached. The project does not take pull requests for now.

A sentence you leave empty shows in English in the app, so you can translate a little at a time.

## Start a new language

You need Node.js and a copy of the project (`yarn install` once):

```
yarn words:new sw Kiswahili
```

Give the language's code and its name written in that language. For a language written from right to left add
`rtl` at the end. This makes `packages/ui/locales/sw.po` with every sentence, empty. Translate it as above, then:

```
yarn words:build
yarn words:check
```

`words:check` tells you about a missing or changed placeholder, a sentence written twice, and a sentence the
app does not know (run `yarn words:extract` first if you added one). It does not notice a sentence the app no
longer uses. If you cannot run
these, attach just the `.po` file to an issue: someone else can build it.

## Good to know

- **Write the way people speak.** Short, plain sentences. The people using the app are community leaders, not
  engineers: say "send" and "save", not "transmit" and "persist".
- **Use the same word for the same thing** everywhere: *connector*, *model server*, *policy*, *job*.
- **One thing may need two sentences.** For a count we have two English sentences, `{count} tool` and
  `{count} tools`. Translate each, and use the form your language needs for one and for many.
- **The product name is never translated:** it is "Action Network Worldwide", and "NGOmate".
- Do not add formatting or links that are not in the English.

## When the code changes

A developer who adds a sentence runs `yarn words:extract`, which adds it, empty, to every language file and keeps
what is translated. Then `yarn words:build` makes the table the app reads. Both files are committed.

## The same word in two places

Some lines show a **context** above the sentence in Poedit (for example `policy`). The same English word can need two
translations: "Open" as the name of a policy is not "Open" on a button. Translate the line for the context it names.

## Try a language without building the app

You need no programming tools for this.

1. Open `template.pot` in Poedit and choose **New translation**. Pick your language. (To improve a language that is already here, open its `.po` file instead.)
2. Translate, and save the file as `<code>.po`, with the short code of the language: `sw.po` for Swahili, `pt-BR.po` for Brazilian Portuguese. Poedit also writes the code into the file, and the app reads it from there.
3. In the app, on the first screen next to the language list, or under **Built-in tools** in the box *Your language*, choose **Add a language** and pick the file. The app keeps a copy in its `languages` folder, next to your notes, speaks the language at once and offers it again every time it starts. Putting a `.po` file into that folder by hand does the same on the next start.

Three header lines help. In Poedit they are under *Catalog → Properties → Custom headers*:

- `X-Native-Name:` the name of the language in its own words, such as `Kiswahili`. Without it the list shows only the code.
- `X-Direction: rtl` for a language written from right to left, such as Arabic or Urdu. Without it the app is laid out left to right.
- `Language:` the code, if the file name does not say it (`messages.po`).

A file with the code of a built-in language (`de.po`) is laid over the built-in words, so you can mend a few lines and leave the rest. A regional file such as `pt-BR.po` only needs the lines that differ from `pt`. Lines left empty, and sentences whose `{placeholders}` differ from the English, show in English. A file may be up to 1 MB. This is for trying a translation. To share one, send the `.po` file so it can be built in.
