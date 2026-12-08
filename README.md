# Engineering Study Lab

A personal website for searchable engineering notes and shuffled flashcards. The vLLM study is included as a working example.

![Engineering Study Lab library with search, folder and upload controls, and the vLLM example study](docs/website-preview.png)

## Run locally

With Python 3 installed, run these commands from the project folder and open [the local lab](http://localhost:8000).

```sh
python scripts/build.py
python -m http.server 8000 --bind 127.0.0.1 --directory dist
```

## Add studies

- Use **Upload a study** to add self-contained `.html` or `.htm` documents immediately. These copies are saved in the current browser and site origin.
- Use **New folder** at the library root or inside an existing folder. Upload from inside a folder to file a study there, or use **Move** on a study card. Folder changes and moves in the web interface are saved in the current browser.
- For a study you want to publish across devices, upload it to `studies/` on GitHub and commit it to `main`. Subfolders under `studies/` become shared folders. The Pages workflow rebuilds the search catalog and deploys the website. For studies with local CSS, images, or scripts, put the assets beside the HTML under `studies/` and refer to them with relative paths.
- Search indexes headings, filenames, descriptions, keywords, and document text. The site uses the first `h1` as the study title, then falls back to `title` or the filename. Optional `description`, `keywords`, and `study-category` meta tags supply library metadata.
- Open a study card to read it full screen. **Daftar isi** follows the study's table of contents when it has one and uses section headings otherwise. It stays alongside the document on desktop and opens above it on mobile.

To add a study’s own flashcards, include this optional JSON block inside its HTML. The lab shuffles the cards together with the starter deck.

```html
<script type="application/json" id="study-questions">
[
  {"question": "What does the KV cache store?", "answer": "The attention keys and values for past tokens."}
]
</script>
```

## Enable GitHub Pages

In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**. If the initial push happened before setup, run **Deploy Engineering Study Lab** manually from the **Actions** tab. Files published through Pages are available to visitors with access to the site.
