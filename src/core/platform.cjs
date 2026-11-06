/**
 * Emplacement des journaux en mode CLI ; la fenêtre utilise app.getPath("userData").
 */
const path = require("node:path");
const os = require("node:os");
function dataDir() {
  return process.platform === "darwin"
    ? path.join(os.homedir(), "Library", "Application Support", "Massive")
    : process.platform === "win32"
      ? path.join(
          process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"),
          "Massive",
        )
      : path.join(
          process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"),
          "Massive",
        );
}
module.exports = { dataDir };
