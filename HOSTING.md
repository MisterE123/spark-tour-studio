# Hosting and loading performance

Publish the tour to a folder on this computer, then upload that website folder to a static HTTPS host. Preserve its subdirectories. A tour hosted under `/museum/` should be opened at `/museum/`, with the trailing slash. The Windows launcher is for local viewing; it is not required on the web server.

## Local viewing and Wi-Fi sharing

The bundled local server compresses HTML, JavaScript, CSS, JSON, SVG and text responses of at least 1 KiB when the browser accepts gzip. Compression streams through bounded buffers; it does not create a second compressed copy of a scan in memory. The editor's local preview and the launcher's HTTPS network share use the same server behavior.

SOG archives, WebP textures, retained RAD/RADC files, voxel collision binaries, binary
models, images, audio, video and byte-range responses remain uncompressed. JSON
SOGS manifests can be compressed. This improves delivery of application text,
not the already encoded splat textures themselves.

Local files use `Cache-Control: no-cache`, an ETag and Last-Modified. A repeat visit can reuse an unchanged cached body after a small `304 Not Modified` validation response. `no-cache` requires checking freshness; it does not mean every unchanged file must be downloaded again. Editing configuration or replacing a local file changes its validator, so the next validation receives the updated body. There is no long-lived immutable cache policy on editable project files.

Local validators are weak. Requests with `If-Range` receive the full current file rather than appending bytes to an unverified older download. Ordinary byte-range streaming retains `206 Partial Content`; normal cache validation can still return `304`.

Existing published launchers need to be replaced by a newly built launcher to receive local server changes. Uploading a published website to a VPS uses that VPS's HTTP configuration instead.

## VPS and static hosting

Enable compression for application text, particularly JavaScript and JSON. The example below belongs in the existing nginx HTTP/server configuration that serves the exported site. Keep the host's normal MIME type configuration and HTTPS setup.

Serve both `.js` and `.mjs` files with a JavaScript MIME type such as
`text/javascript`. The locally bundled physics module uses `.mjs`; a browser
rejects it if the host returns `application/octet-stream` or an HTML fallback.
If an older MIME map omits `mjs`, add it to the existing JavaScript entry while
preserving the other type mappings. The bundled local launcher already handles
both extensions. Retrying a failed physics request may add a query parameter;
serve the same asset bytes when that parameter is present.

```nginx
gzip on;
gzip_comp_level 5;
gzip_min_length 1024;
gzip_vary on;
gzip_types text/javascript application/javascript application/json
           text/css image/svg+xml text/plain;
etag on;

# Example when the tour is uploaded beneath an existing /museum/ directory.
location /museum/ {
    try_files $uri $uri/ =404;
    add_header Cache-Control "no-cache";
}
```

HTML is already included by nginx's gzip module. Avoid a blanket `gzip_types *`: the splat files and most media are already encoded, and ranged binary delivery must retain its original byte offsets. Preserve any existing CORS or other hosting headers when adapting the example. See the official [nginx gzip](https://nginx.org/en/docs/http/ngx_http_gzip_module.html) and [response header](https://nginx.org/en/docs/http/ngx_http_headers_module.html) documentation.

In the browser's Network panel, verify that the large application JavaScript and tour JSON have `Content-Encoding: gzip` and a transferred size below their decoded size. On a repeat request, check for cache reuse or `304`. Keep HTML and `config/` current through revalidation. Only apply a long cache lifetime to files whose versioned names will never be overwritten; a general long-lived cache rule on the whole tour can retain old configuration or scans.

## Splat and collision delivery

This experimental viewer accepts `.sog`, loose `meta.json`, and streamed
`lod-meta.json` entry points. Serve JSON with `application/json`, textures with
`image/webp`, and `.sog` archives with `application/octet-stream`. Preserve each
manifest's referenced folders and filenames, including every detail level and
any environment asset. A single `.sog` does not provide streamed LoD by itself.
New RAD imports are disabled in the Radix experiment.

Text compression does not change SH degree, splat count or SOGS chunk sizes.
Compare lower-SH imports or different conversion chunk settings while keeping
the original. Viewer presets change rendering work independently of source size.

For older bundled viewers that stream RAD, the asset host must honor byte-range requests with correct `206 Partial Content` and `Content-Range` responses. SOGS textures and voxel collision files are fetched as whole objects. Do not rewrite missing SOGS manifests, `.sog`,
`.webp`, retained `.rad`/`.radc`, collision or media paths to the HTML entry point.
A missing asset must return `404` so the viewer can report the actual failure.

Set `assetBaseUrl` or per-scene `sceneUrls` in `config/hosting.json` to move splats. Set `collisionBaseUrl` independently to move collision. Keep each scene's `colliders/<id>/scene.voxel.json` and `scene.voxel.bin` side by side under that base. Serve the JSON as `application/json` and the binary as `application/octet-stream`. The viewer fetches both files in full when it needs collision; splat streaming is separate. Keep app files on the website origin. Enable CORS for that origin on any separate asset host, and use HTTPS for immersive WebXR outside localhost.

Object inspector bubbles use a standalone `.sog` archive. Each inspector's
`objectSog` in `config/tour.json` accepts a path relative to the tour website or
an absolute HTTPS URL. A folder that includes the scene files contains both local and remote archives.
When scene files are hosted somewhere else, local archives are included and explicit HTTPS URLs are kept.

Studio's file chooser encodes local filenames in asset URLs. A file named `Photo #1.png` is referenced as `Photo%20%231.png`; a literal `%20` in a filename becomes `%2520`. Keep these encoded references when editing configuration. A real URL query or fragment remains separate, for example `Photo%20%231.png?rev=2#detail`.

Manifest companion references follow URL rules too. For a physical texture named
`part #1.webp`, its reference must be `part%20%231.webp`. A raw `#` is a fragment,
and a raw `%20` means a space. This also applies to retained RAD metadata: encoding
the root cannot repair mismatched internal companion references. Studio validates
and copies references without rewriting original source assets. Published
companions must remain inside the scene's asset folder; traversal, private editor
files and links escaping that folder are rejected.

Keep `licenses/` in every deployment. It includes the full World Labs MIT notice
for the Radix renderer and adapted SOGS LoD example code, pinned provenance and
modification notes. These dependency notices are separate from the tour author's
own branding and copyright.

Compare first visits separately from repeat visits, using the same scene, camera, rendering preset and device. Network transfer and GPU frame rate can each limit perceived loading. Local-loopback compression timings do not predict performance over a visitor's Wi-Fi or Internet connection.
