import AppKit
import CryptoKit

// Finder supplies a minimal PATH. Use the exact project and runtime selected at install time.
let root = URL(fileURLWithPath: Bundle.main.object(forInfoDictionaryKey: "ShopRoot") as! String)
let node = Bundle.main.object(forInfoDictionaryKey: "ShopNode") as! String
let address = URL(string: "http://127.0.0.1:3468/shop")!
let dataRoot = root.appendingPathComponent("data")
let log = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/TikTokShopLauncher.log")

// Match the workspace returned by commerce/store.ts, including an activated restore.
func workspaceKey() throws -> String {
    let marker = dataRoot.appendingPathComponent("shop-active-restore")
    let active = FileManager.default.fileExists(atPath: marker.path)
        ? try String(contentsOf: marker, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines) : ""
    let folder = active.isEmpty ? "shop-workbench" : "shop-restores/" + active
    return SHA256.hash(data: Data(dataRoot.appendingPathComponent(folder).path.utf8))
        .prefix(8).map { String(format: "%02x", $0) }.joined()
}

@MainActor
final class Launcher: NSObject, NSApplicationDelegate {
    private var item: NSStatusItem!
    private var server: Process?
    private var busy = false
    private var quitting = false
    private let session = URLSession(configuration: .ephemeral)

    func applicationDidFinishLaunching(_ notification: Notification) {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let menu = NSMenu()
        for (name, action) in [("打开工作台", #selector(show)), ("查看启动日志", #selector(showLog)), ("停止工作台并退出", #selector(stop))] {
            menu.addItem(withTitle: name, action: action, keyEquivalent: "").target = self
        }
        item.menu = menu
        show()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        show()
        return false
    }

    @objc func showLog() { NSWorkspace.shared.open(log) }
    @objc func stop() { NSApp.terminate(nil) }

    func applicationWillTerminate(_ notification: Notification) {
        quitting = true
        if let server, server.isRunning { server.terminate() }
    }

    private func fail(_ reason: String) {
        guard !quitting else { return }
        quitting = true
        let alert = NSAlert()
        alert.messageText = "TikTok Shop 工作台未能启动"
        alert.informativeText = reason
        alert.addButton(withTitle: "关闭")
        if server != nil { alert.addButton(withTitle: "查看日志") }
        NSApp.activate(ignoringOtherApps: true)
        if alert.runModal() == .alertSecondButtonReturn { showLog() }
        stop()
    }

    private func start() throws {
        let child = Process()
        child.currentDirectoryURL = root
        child.executableURL = URL(fileURLWithPath: "/bin/zsh")
        child.arguments = ["-f", "-c", """
        set -eu
        export FFMPEG_PATH="$("$SHOP_NODE" -p "require('ffmpeg-static')")"
        export FFPROBE_PATH="$("$SHOP_NODE" -p "require('@ffprobe-installer/ffprobe').path")"
        export PATH="${FFMPEG_PATH:h}:${FFPROBE_PATH:h}:$PATH"
        exec "$SHOP_NODE" node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3468
        """]
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        env["SHOP_NODE"] = node
        env["APP_DATA_DIR"] = dataRoot.path
        env["NEXT_TELEMETRY_DISABLED"] = "1"
        // This Mac's opt-in only exposes the real API choice. Each request still needs consent.
        env["SHOP_LIVE_MEDIA"] = UserDefaults.standard.bool(forKey: "ShopLiveMedia") ? "1" : "0"
        env["SHOP_TEMPORARY_PREVIEW"] = "0"
        env.removeValue(forKey: "NODE_ENV")
        child.environment = env
        try FileManager.default.createDirectory(at: log.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data().write(to: log, options: .atomic)
        let output = try FileHandle(forWritingTo: log)
        child.standardOutput = output
        child.standardError = output
        child.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async { [weak self] in
                self?.fail("本机服务已停止。请查看启动日志，确认没有其他工作台正在运行。")
            }
        }
        try child.run()
        server = child
    }

    @objc func show() {
        guard !busy && !quitting else { return }
        busy = true
        item.button?.title = "Shop 启动中…"
        Task {
            defer { busy = false }
            guard FileManager.default.isExecutableFile(atPath: node),
                  FileManager.default.fileExists(atPath: root.appendingPathComponent("node_modules/next/dist/bin/next").path)
            else { return fail("找不到项目或 Node.js。请确认项目目录未移动，并允许访问“文稿”文件夹。") }
            let deadline = Date().addingTimeInterval(100)
            while !quitting && Date() < deadline {
                do {
                    let (page, response) = try await session.data(for: URLRequest(url: address, timeoutInterval: 45))
                    guard (response as? HTTPURLResponse)?.statusCode == 200,
                          String(decoding: page, as: UTF8.self).contains("TikTok Shop 视频工作台") else {
                        return fail("3468 端口没有返回工作台页面。请检查端口占用或启动日志。")
                    }
                    let api = URL(string: "/api/shop?jobLimit=1", relativeTo: address)!.absoluteURL
                    let (body, _) = try await session.data(for: URLRequest(url: api, timeoutInterval: 45))
                    let info = try JSONSerialization.jsonObject(with: body) as? [String: Any]
                    guard let key = info?["workspaceKey"] as? String, key == (try workspaceKey()) else {
                        return fail("工作台没有载入日常数据。请先检查恢复设置，或关闭占用 3468 端口的演示服务。")
                    }
                    item.button?.title = "Shop"
                    NSWorkspace.shared.open(address)
                    // An already running server belongs to its original launcher.
                    if server == nil { stop() }
                    return
                } catch let error as URLError where error.code == .cannotConnectToHost {
                    if server == nil {
                        do { try start() } catch { return fail(error.localizedDescription) }
                    }
                    try? await Task.sleep(nanoseconds: 500_000_000)
                } catch {
                    return fail("未能连接本机工作台。\(error.localizedDescription)")
                }
            }
            fail("启动时间过长，请检查启动日志。")
        }
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = Launcher()
    app.delegate = delegate
    withExtendedLifetime(delegate) { app.run() }
}
