/**
 * Construction sur Mac du helper Swift et des ressources de l’application.
 */
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs/promises");
async function main() {
  if (process.platform !== "darwin")
    throw Error(
      "Compilation à effectuer sur le Mac (Xcode Command Line Tools).",
    );
  const root = path.resolve(__dirname, "..");
  const r = spawnSync(
    "/usr/bin/xcrun",
    [
      "swiftc",
      "-O",
      path.join(root, "native/MassiveMac.swift"),
      "-o",
      path.join(root, "native/massive-mac"),
      "-framework",
      "AppKit",
    ],
    { stdio: "inherit" },
  );
  if (r.error || r.status !== 0) throw Error("Compilation Swift échouée");
  const icons = path.join(root, "resources/Massive.iconset");
  await fs.mkdir(icons, { recursive: true });
  for (const size of [16, 32, 128, 256, 512])
    for (const scale of [1, 2])
      await require("sharp")(path.join(root, "resources/icon.svg"))
        .resize(size * scale)
        .png()
        .toFile(
          path.join(
            icons,
            `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`,
          ),
        );
  const icon = spawnSync(
    "/usr/bin/iconutil",
    ["-c", "icns", icons, "-o", path.join(root, "resources/icon.icns")],
    { stdio: "inherit" },
  );
  if (icon.error || icon.status !== 0)
    throw Error("Création de l’icône échouée");
  console.log("Composant macOS et icône prêts.");
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
