import SwiftUI

struct ClockFace: View {
    let cycleOrigin: Date?
    let fixedText: String?
    @Environment(\.colorScheme) private var colorScheme
    var body: some View {
        GeometryReader { geometry in
            Group {
                if let origin = cycleOrigin {
                    Text(TimeDataSource<Date>.durationOffset(to: origin), format: ClockAnchor.minuteFormat)
                } else { Text(verbatim: fixedText ?? "--:--") }
            }
            .font(.system(size: min(geometry.size.width * 0.34, geometry.size.height * 0.4), weight: .light, design: .default))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .multilineTextAlignment(.center)
            .foregroundStyle(colorScheme == .dark ? Color.white : Color.black)
            .padding(18)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
        }
        .environment(\.locale, Locale(identifier: "en_US_POSIX"))
    }
}
enum ClockPalette {
    static func background(_ scheme: ColorScheme) -> Color { scheme == .dark ? Color(white: 0.055) : Color(white: 0.975) }
}
