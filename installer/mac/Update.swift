import AppKit
import CryptoKit
import Darwin
import Foundation
import Security

let fm = FileManager.default
let bundleID = "com.softbillbooks.desktop"
struct UpdateError: LocalizedError {
    var message: String
    var errorDescription: String? { message }
    init(_ message: String) { self.message = message }
}
func command(_ executable: String, _ arguments: [String]) throws {
    let task = Process()
    task.executableURL = URL(fileURLWithPath: executable)
    task.arguments = arguments
    task.standardOutput = FileHandle.nullDevice
    task.standardError = FileHandle.nullDevice
    try task.run()
    task.waitUntilExit()
    guard task.terminationStatus == 0 else { throw UpdateError("SoftBill could not verify or open the update.") }
}
func running(_ target: URL) -> [NSRunningApplication] {
    return NSRunningApplication.runningApplications(withBundleIdentifier:bundleID).filter {
        !$0.isTerminated && $0.bundleURL?.standardizedFileURL.path == target.path
    }
}
func reopenAndConfirm(_ target: URL) throws {
    try command("/usr/bin/open",[target.path])
    let until = Date().addingTimeInterval(65)
    while Date() < until {
        if running(target).contains(where:{ $0.isFinishedLaunching }) { return }
        RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }
    throw UpdateError("macOS could not confirm that SoftBill opened. Check the Mac installation guide on the SoftBill download portal.")
}
func digest(_ url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var hash = SHA256()
    while let data = try handle.read(upToCount: 1024 * 1024), !data.isEmpty { hash.update(data: data) }
    return hash.finalize().map { String(format: "%02x", $0) }.joined()
}
func info(_ app: URL) throws -> String {
    let plist = app.appendingPathComponent("Contents/Info.plist")
    let raw = try Data(contentsOf: plist)
    let value = try PropertyListSerialization.propertyList(from: raw, format: nil) as? [String: Any]
    guard value?["CFBundleIdentifier"] as? String == bundleID,
          value?["CFBundleExecutable"] as? String == "SoftBill",
          let version = value?["CFBundleShortVersionString"] as? String else { throw UpdateError("This installation is not SoftBill Desktop.") }
    return version
}
func verifyPublisher(_ old: URL, _ new: URL) throws {
    var code: SecStaticCode?
    guard SecStaticCodeCreateWithPath(old as CFURL, [], &code) == errSecSuccess, let original = code else {
        throw UpdateError("The installed application signature is unavailable.")
    }
    var details: CFDictionary?
    guard SecCodeCopySigningInformation(original, SecCSFlags(rawValue: kSecCSSigningInformation), &details) == errSecSuccess else {
        throw UpdateError("The installed application signature could not be checked.")
    }
    if let team = (details as NSDictionary?)?[kSecCodeInfoTeamIdentifier] as? String {
        guard team.range(of: "^[A-Z0-9]{10}$", options: .regularExpression) != nil else { throw UpdateError("Invalid publisher identity.") }
        try command("/usr/bin/codesign", ["--verify","--deep","--strict","-R","anchor apple generic and certificate leaf[subject.OU] = \""+team+"\"",new.path])
    } else { try command("/usr/bin/codesign", ["--verify","--deep","--strict",new.path]) }
}
let args = CommandLine.arguments
guard args.count == 8, let pid = Int32(args[1]), pid > 1 else { exit(2) }
let archive = URL(fileURLWithPath: args[2]), expected = args[3], version = args[4]
let target = URL(fileURLWithPath: args[5]).standardizedFileURL
let reopen = args[6] == "restart", result = URL(fileURLWithPath: args[7])
let parent = target.deletingLastPathComponent()
let stage = parent.appendingPathComponent(".softbill-update-"+UUID().uuidString)
let replacement = stage.appendingPathComponent("SoftBill.app")
var ready = false, swapped = false, ownsStage = false, retainBackup = false
func send(_ line: String) { FileHandle.standardOutput.write(Data((line+"\n").utf8)) }
func swap() throws {
    guard renamex_np(target.path, replacement.path, UInt32(RENAME_SWAP)) == 0 else { throw UpdateError("macOS could not replace SoftBill in Applications.") }
}
do {
    let directories = ["/Applications",fm.homeDirectoryForCurrentUser.appendingPathComponent("Applications").path]
    guard directories.contains(parent.path),target.lastPathComponent == "SoftBill.app",
          target.resolvingSymlinksInPath().path == target.path else {
        throw UpdateError("Open SoftBill.app from Applications to update this installation.")
    }
    let lock = open(result.deletingLastPathComponent().appendingPathComponent("install.lock").path,O_CREAT|O_RDWR|O_CLOEXEC,0o600)
    guard lock >= 0 && flock(lock,LOCK_EX|LOCK_NB) == 0 else { throw UpdateError("Another SoftBill update is running.") }
    defer { close(lock) }
    let oldVersion = try info(target)
    guard version.compare(oldVersion,options:.numeric) == .orderedDescending else { throw UpdateError("A newer or equal version is already installed.") }
    guard try digest(archive) == expected else { throw UpdateError("The downloaded update changed. Download it again.") }
    do { try fm.createDirectory(at:stage,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700]); ownsStage = true }
    catch { throw UpdateError("Your account needs permission to update this Applications folder. Use the Mac installer from the SoftBill download portal.") }
    defer { if ownsStage && !retainBackup { try? fm.removeItem(at:stage) } }
    try command("/usr/bin/ditto",["-x","-k","--qtn",archive.path,stage.path])
    guard replacement.resolvingSymlinksInPath().path == replacement.path,try info(replacement) == version else {
        throw UpdateError("The downloaded bundle does not match the requested version.")
    }
    try verifyPublisher(target,replacement)
    // Carry the Internet download marker across extraction; Gatekeeper makes the launch decision.
    let attribute = "com.apple.quarantine"
    let count = getxattr(archive.path,attribute,nil,0,0,0)
    if count > 0 {
        var value = [UInt8](repeating:0,count:count)
        guard getxattr(archive.path,attribute,&value,count,0,0) == count &&
              setxattr(replacement.path,attribute,value,count,0,0) == 0 else { throw UpdateError("macOS could not preserve the download's origin.") }
    }
    ready = true
    send("READY")
    for _ in 0..<600 {
        if kill(pid,0) == -1 && errno == ESRCH { break }
        Thread.sleep(forTimeInterval:0.2)
    }
    guard kill(pid,0) == -1 && errno == ESRCH else { throw UpdateError("SoftBill is still open. Try the update again.") }
    guard running(target).isEmpty,
          try info(target) == oldVersion else { throw UpdateError("SoftBill reopened or changed before the update finished.") }
    try swap(); swapped = true
    do {
        guard try info(target) == version else { throw UpdateError("Installed version does not match.") }
        if reopen { try reopenAndConfirm(target) }
    } catch {
        if running(target).isEmpty {
            do { try swap(); swapped = false }
            catch { retainBackup = true }
        } else { retainBackup = true }
        throw error
    }
    // Root-owned previous installations may require Finder's normal Trash handling.
    do { try fm.removeItem(at:replacement) }
    catch {
        do { try fm.trashItem(at:replacement,resultingItemURL:nil) }
        catch { try? fm.moveItem(at:replacement,to:stage.appendingPathComponent("PreviousSoftBill.backup")) }
    }
    try? "ok".write(to:result,atomically:true,encoding:.utf8)
} catch {
    let message = error.localizedDescription
    if ready {
        try? ("error: "+message).write(to:result,atomically:true,encoding:.utf8)
        if reopen && !swapped { try? command("/usr/bin/open",[target.path]) }
    } else { send(message) }
    exit(1)
}
