// macOS integration: no shell, no Rez/DeRez/SetFile, no manual Trash moves.
import Foundation
import AppKit
import Darwin
struct Failure: Error { let message: String }
func fail(_ s: String) throws -> Never { throw Failure(message:s) }
let fm = FileManager.default
let tagKey = "com.apple.metadata:_kMDItemUserTags"
let commentKey = "com.apple.metadata:kMDItemFinderComment"
func attr(_ p: String, _ k: String) throws -> Data? {
    let n = getxattr(p,k,nil,0,0,0)
    if n < 0 { if errno == ENOATTR { return nil }; try fail("Lecture attribut \(k) : \(String(cString:strerror(errno)))") }
    var d=Data(count:n)
    let r=d.withUnsafeMutableBytes { getxattr(p,k,$0.baseAddress,n,0,0) }
    if r < 0 { try fail("Lecture attribut impossible") };return d
}
func setAttr(_ p:String,_ k:String,_ d:Data?) throws {
    if let d=d {
        let r=d.withUnsafeBytes { setxattr(p,k,$0.baseAddress,d.count,0,0) }
        if r != 0 { try fail("Écriture attribut \(k) impossible") }
    } else if removexattr(p,k,0) != 0 && errno != ENOATTR { try fail("Suppression attribut \(k) impossible") }
}
func tags(_ p:String) throws -> [String] {
    guard let d=try attr(p,tagKey) else { return [] }
    return (try PropertyListSerialization.propertyList(from:d,options:[],format:nil) as? [String]) ?? []
}
func snapshot(_ p:String) throws -> [String:Any] {
    let a=try fm.attributesOfItem(atPath:p)
    let finder=try attr(p,"com.apple.FinderInfo")
    var result:[String:Any] = ["birth":(a[.creationDate] as! Date).timeIntervalSince1970,
      "modified":(a[.modificationDate] as! Date).timeIntervalSince1970,
      "tags":try tags(p),"label":finder != nil && finder!.count>=10 ? Int(finder![9]&0x0e) : 0]
    for k in [tagKey,commentKey] { if let d=try attr(p,k) { result[k]=d.base64EncodedString() } }
    if let f=finder, f.count>=10, f[8]&0x04 != 0, let d=NSWorkspace.shared.icon(forFile:p).tiffRepresentation { result["icon"]=d.base64EncodedString() }
    return result
}
func apply(_ p:String,_ meta:[String:Any],_ preserveIcon:Bool) throws {
    if preserveIcon, let b=meta["icon"] as? String,let d=Data(base64Encoded:b),let icon=NSImage(data:d) {
        if !NSWorkspace.shared.setIcon(icon,forFile:p,options:[]) { try fail("Impossible de restaurer l’icône") }
    }
    for k in [tagKey,commentKey] {try setAttr(p,k,(meta[k] as? String).flatMap{Data(base64Encoded:$0)})}
    if let list=meta["tags"] as? [String] {
        let d=try PropertyListSerialization.data(fromPropertyList:list,format:.binary,options:0)
        if !list.isEmpty {try setAttr(p,tagKey,d)}
    }
    var info=try attr(p,"com.apple.FinderInfo") ?? Data(count:32)
    if info.count>=10 {info[9]=(info[9]&0xf1)|UInt8((meta["label"] as? Int) ?? 0);try setAttr(p,"com.apple.FinderInfo",info)}
    guard let birth=meta["birth"] as? Double,let modified=meta["modified"] as? Double else {try fail("Dates manquantes")}
    try fm.setAttributes([.creationDate:Date(timeIntervalSince1970:birth),.modificationDate:Date(timeIntervalSince1970:modified)],ofItemAtPath:p)
    let actual=try fm.attributesOfItem(atPath:p)
    for (k,t) in [(FileAttributeKey.creationDate,birth),(.modificationDate,modified)] {
        if abs((actual[k] as! Date).timeIntervalSince1970-t)>0.01 {try fail("Date non conservée : \(k.rawValue)")}
    }
    if Set(try tags(p)) != Set((meta["tags"] as? [String]) ?? []) {try fail("Tags non conservés")}
    if try attr(p,commentKey) != (meta[commentKey] as? String).flatMap({Data(base64Encoded:$0)}) {try fail("Commentaire Finder non conservé")}
}
do {
    let input=FileHandle.standardInput.readDataToEndOfFile()
    let j=try JSONSerialization.jsonObject(with:input) as! [String:Any]
    let op=j["op"] as! String,p=j["path"] as! String
    var out:[String:Any] = ["ok":true]
    switch op {
    case "snapshot":out=try snapshot(p)
    case "apply":try apply(p,j["meta"] as! [String:Any],(j["preserveIcon"] as? Bool) ?? true)
    case "icon":
        guard let image=NSImage(contentsOfFile:j["image"] as! String) else {try fail("Image d’icône illisible")}
        if !NSWorkspace.shared.setIcon(image,forFile:p,options:[]) {try fail("Installation de l’icône impossible")}
    case "trash":try fm.trashItem(at:URL(fileURLWithPath:p),resultingItemURL:nil)
    default:try fail("Opération inconnue")
    }
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:out))
} catch {
    let message=(error as? Failure)?.message ?? error.localizedDescription
    FileHandle.standardError.write(Data(message.utf8));exit(1)
}
