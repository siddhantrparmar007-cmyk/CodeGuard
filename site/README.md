# Preview the landing page

The [Pages workflow](../.github/workflows/pages.yml) publishes the HTML, stylesheet, diagram and six media files on changes to `site/`, `assets/` or the workflow on `main`. The relative links work under `/CodeGuard/` and at a domain root.

Run these commands from the repository root in PowerShell with Python 3. The preview uses its own temporary directory and serves only on the local machine.

```powershell
$preview = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("codeguard-site-" + [Guid]::NewGuid()))
$page = New-Item -ItemType Directory -Path (Join-Path $preview.FullName "CodeGuard")
Copy-Item -Path site/* -Destination $page.FullName
Copy-Item -Path assets -Destination $page.FullName -Recurse
python -m http.server 8080 --bind 127.0.0.1 --directory $preview.FullName
```

Open [the local preview](http://127.0.0.1:8080/CodeGuard/). Check the desktop and mobile layouts, copy a command, toggle the walkthrough, play the brag film and open the 36-second checkout demo. Use a server with HTTP range support to test seeking in either video. Stop the server with Ctrl+C. Repeat the staging steps after edits to refresh the copy.
