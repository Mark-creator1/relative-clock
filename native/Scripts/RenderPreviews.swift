import AppKit
import SwiftUI

@main struct RenderPreviews {
    @MainActor static func main() throws {
        let destination = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
        for (name, scheme) in [("light", ColorScheme.light), ("dark", ColorScheme.dark)] {
            // The rounded mask is for this standalone preview only. Real widgets
            // use WidgetKit's native container; ClockFace has no custom border.
            let view = ClockFace(cycleOrigin: nil, fixedText: "09:36")
                .frame(width: 170, height: 170)
                .background(ClockPalette.background(scheme))
                .clipShape(RoundedRectangle(cornerRadius: 25, style: .continuous))
                .environment(\.colorScheme, scheme)
            let renderer = ImageRenderer(content: view); renderer.scale = 3
            guard let image = renderer.nsImage, let tiff = image.tiffRepresentation,
                  let bitmap = NSBitmapImageRep(data: tiff), let png = bitmap.representation(using: .png, properties: [:]) else { throw ClockError.invalidData }
            try png.write(to: destination.appendingPathComponent("widget-\(name).png"))
        }
        print("Rendered native SwiftUI light/dark previews.")
    }
}
