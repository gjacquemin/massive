/**
 * Conservation des dates et intégration native.
 * macOS : helper Swift pour les tags, commentaires et icônes Finder.
 * Windows : PowerShell pour la date de création ; Electron fournit la corbeille en mode GUI.
 */
const fs = require("node:fs/promises");
const path = require("node:path");
const { run } = require("./process.cjs");
class Metadata {
  constructor({ helper, trash } = {}) {
    this.helper =
      helper || path.resolve(__dirname, "../..", "native/massive-mac");
    this.trashImpl = trash;
  }
  async native(data) {
    // Une icône Finder TIFF encodée en base64 peut dépasser 16 Mio.
    // La réponse doit rester entière : en couper le début détruit le JSON.
    const { stdout } = await run(this.helper, [], {
      input: JSON.stringify(data),
      maxOutput: 256 * 1024 * 1024,
    });
    try {
      return JSON.parse(stdout);
    } catch (error) {
      // Éviter de remplir le journal avec le contenu binaire de l’icône.
      throw new Error(
        `Réponse JSON invalide du composant macOS (${data.op}, ${Buffer.byteLength(stdout)} octets). Réinstallez Massive avec Installer-macOS.command.`,
        { cause: error },
      );
    }
  }
  async ready() {
    if (process.platform === "darwin") await fs.access(this.helper, 1);
  }
  // Capture les dates et l’identité du fichier avant de le traiter.
  async snapshot(file) {
    const st = await fs.stat(file);
    const meta = {
      atime: st.atimeMs,
      mtime: st.mtimeMs,
      birthtime: st.birthtimeMs,
      size: st.size,
      ino: st.ino,
      dev: st.dev,
    };
    if (process.platform === "darwin")
      meta.mac = await this.native({ op: "snapshot", path: file });
    return meta;
  }
  // Refuse de supprimer une source dont le contenu ou l’identité a changé pendant le lot.
  async assertUnchanged(file, meta) {
    const s = await fs.stat(file);
    if (
      s.ino !== meta.ino ||
      s.dev !== meta.dev ||
      s.size !== meta.size ||
      Math.abs(s.mtimeMs - meta.mtime) > 0.01
    )
      throw new Error("La source a changé pendant le traitement : " + file);
  }
  // Restaure puis vérifie les dates ; le helper macOS vérifie aussi les attributs Finder.
  async apply(file, meta, { preserveIcon = true } = {}) {
    if (meta.mac)
      await this.native({
        op: "apply",
        path: file,
        meta: meta.mac,
        preserveIcon,
      });
    if (process.platform === "win32")
      await this.windows({
        op: "dates",
        path: file,
        birthtime: meta.birthtime,
      });
    // mac helper sets birthtime; utimes restores the independent access time too.
    await fs.utimes(file, meta.atime / 1000, meta.mtime / 1000);
    const s = await fs.stat(file);
    if (
      process.platform === "win32" &&
      Math.abs(s.birthtimeMs - meta.birthtime) > 2
    )
      throw new Error("Date de création non conservée");
    if (Math.abs(s.mtimeMs - meta.mtime) > 2)
      throw new Error("Date de modification non conservée");
  }
  async icon(file, image) {
    if (process.platform !== "darwin")
      throw new Error("Icônes Finder disponibles uniquement sur macOS");
    await this.native({ op: "icon", path: file, image });
  }
  async windows(data) {
    // Fixed script; paths travel as JSON over stdin, never as PowerShell source.
    const script = `$ErrorActionPreference='Stop'; $d=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json; if($d.op -eq 'dates'){[IO.File]::SetCreationTimeUtc($d.path,[DateTimeOffset]::FromUnixTimeMilliseconds([long]$d.birthtime).UtcDateTime)}elseif($d.op -eq 'trash'){Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($d.path,[Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs,[Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin,[Microsoft.VisualBasic.FileIO.UICancelOption]::ThrowException)}`;
    await run(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      { input: Buffer.from(JSON.stringify(data), "utf8").toString("base64") },
    );
  }
  // Utilise une API de corbeille native ; aucun déplacement manuel vers un dossier Trash.
  async trash(file) {
    if (this.trashImpl) return this.trashImpl(file);
    if (process.platform === "win32")
      return this.windows({ op: "trash", path: file });
    if (process.platform !== "darwin")
      throw new Error("Corbeille native indisponible sur ce système");
    await this.native({ op: "trash", path: file });
  }
}
module.exports = { Metadata };
