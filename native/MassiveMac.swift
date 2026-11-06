// Intégration macOS native : attributs Finder, icônes et corbeille système.
// Une requête JSON arrive sur stdin ; le résultat JSON est renvoyé sur stdout.
// Aucun appel à seticon.sh, Rez, DeRez ou SetFile n’est nécessaire.
import Foundation
import AppKit
import Darwin

struct Failure: Error {
    let message: String
}

func fail(_ message: String) throws -> Never {
    throw Failure(message: message)
}

let fm = FileManager.default
let tagKey = "com.apple.metadata:_kMDItemUserTags"
let commentKey = "com.apple.metadata:kMDItemFinderComment"

// Lecture d’un attribut étendu. L’absence d’attribut n’est pas une erreur.
func attr(_ path: String, _ key: String) throws -> Data? {
    let count = getxattr(path, key, nil, 0, 0, 0)
    if count < 0 {
        if errno == ENOATTR { return nil }
        try fail("Lecture attribut \(key) : \(String(cString: strerror(errno)))")
    }

    var data = Data(count: count)
    let result = data.withUnsafeMutableBytes {
        getxattr(path, key, $0.baseAddress, count, 0, 0)
    }
    if result < 0 { try fail("Lecture attribut impossible") }
    return data
}

func setAttr(_ path: String, _ key: String, _ data: Data?) throws {
    if let data = data {
        let result = data.withUnsafeBytes {
            setxattr(path, key, $0.baseAddress, data.count, 0, 0)
        }
        if result != 0 { try fail("Écriture attribut \(key) impossible") }
    } else if removexattr(path, key, 0) != 0 && errno != ENOATTR {
        try fail("Suppression attribut \(key) impossible")
    }
}

// Les tags sont une plist Apple ; leurs suffixes de couleur sont conservés.
func tags(_ path: String) throws -> [String] {
    guard let data = try attr(path, tagKey) else { return [] }
    return (try PropertyListSerialization.propertyList(
        from: data, options: [], format: nil
    ) as? [String]) ?? []
}

func snapshot(_ path: String) throws -> [String: Any] {
    let attributes = try fm.attributesOfItem(atPath: path)
    let finder = try attr(path, "com.apple.FinderInfo")
    var result: [String: Any] = [
        "birth": (attributes[.creationDate] as! Date).timeIntervalSince1970,
        "modified": (attributes[.modificationDate] as! Date).timeIntervalSince1970,
        "tags": try tags(path),
        "label": finder != nil && finder!.count >= 10 ? Int(finder![9] & 0x0e) : 0
    ]

    // Le JSON transporte les attributs binaires en base64.
    for key in [tagKey, commentKey] {
        if let data = try attr(path, key) {
            result[key] = data.base64EncodedString()
        }
    }

    // Le bit 0x04 indique une icône personnalisée : ne pas recopier l’icône générique.
    if let info = finder, info.count >= 10, info[8] & 0x04 != 0,
       let data = NSWorkspace.shared.icon(forFile: path).tiffRepresentation {
        result["icon"] = data.base64EncodedString()
    }
    return result
}

func apply(_ path: String, _ meta: [String: Any], _ preserveIcon: Bool) throws {
    if preserveIcon,
       let encoded = meta["icon"] as? String,
       let data = Data(base64Encoded: encoded),
       let icon = NSImage(data: data) {
        if !NSWorkspace.shared.setIcon(icon, forFile: path, options: []) {
            try fail("Impossible de restaurer l’icône")
        }
    }

    for key in [tagKey, commentKey] {
        try setAttr(path, key, (meta[key] as? String).flatMap { Data(base64Encoded: $0) })
    }
    if let list = meta["tags"] as? [String] {
        let data = try PropertyListSerialization.data(
            fromPropertyList: list, format: .binary, options: 0
        )
        if !list.isEmpty { try setAttr(path, tagKey, data) }
    }

    // Ne modifier que les bits de couleur du Finder, en conservant les autres drapeaux.
    var info = try attr(path, "com.apple.FinderInfo") ?? Data(count: 32)
    if info.count >= 10 {
        info[9] = (info[9] & 0xf1) | UInt8((meta["label"] as? Int) ?? 0)
        try setAttr(path, "com.apple.FinderInfo", info)
    }

    // Restaurer les dates après les écritures d’attributs, puis vérifier le résultat.
    guard let birth = meta["birth"] as? Double,
          let modified = meta["modified"] as? Double else {
        try fail("Dates manquantes")
    }
    try fm.setAttributes([
        .creationDate: Date(timeIntervalSince1970: birth),
        .modificationDate: Date(timeIntervalSince1970: modified)
    ], ofItemAtPath: path)

    let actual = try fm.attributesOfItem(atPath: path)
    for (key, expected) in [(FileAttributeKey.creationDate, birth), (.modificationDate, modified)] {
        if abs((actual[key] as! Date).timeIntervalSince1970 - expected) > 0.01 {
            try fail("Date non conservée : \(key.rawValue)")
        }
    }
    if Set(try tags(path)) != Set((meta["tags"] as? [String]) ?? []) {
        try fail("Tags non conservés")
    }
    if try attr(path, commentKey) != (meta[commentKey] as? String).flatMap({ Data(base64Encoded: $0) }) {
        try fail("Commentaire Finder non conservé")
    }
}

// Protocole privé utilisé par src/core/metadata.cjs.
do {
    let input = FileHandle.standardInput.readDataToEndOfFile()
    let request = try JSONSerialization.jsonObject(with: input) as! [String: Any]
    let operation = request["op"] as! String
    let path = request["path"] as! String
    var output: [String: Any] = ["ok": true]

    switch operation {
    case "snapshot":
        output = try snapshot(path)
    case "apply":
        try apply(path, request["meta"] as! [String: Any], (request["preserveIcon"] as? Bool) ?? true)
    case "icon":
        guard let image = NSImage(contentsOfFile: request["image"] as! String) else {
            try fail("Image d’icône illisible")
        }
        if !NSWorkspace.shared.setIcon(image, forFile: path, options: []) {
            try fail("Installation de l’icône impossible")
        }
    case "trash":
        // API native : respecte les corbeilles des volumes et le comportement Finder.
        try fm.trashItem(at: URL(fileURLWithPath: path), resultingItemURL: nil)
    default:
        try fail("Opération inconnue")
    }

    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: output))
} catch {
    let message = (error as? Failure)?.message ?? error.localizedDescription
    FileHandle.standardError.write(Data(message.utf8))
    exit(1)
}
