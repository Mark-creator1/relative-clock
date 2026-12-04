// swift-tools-version: 6.0
import PackageDescription
let package = Package(
    name: "RelativeClockCore",
    platforms: [.macOS(.v15), .iOS(.v18)],
    products: [.library(name: "ClockCore", targets: ["ClockCore"])],
    targets: [
        .target(name: "ClockCore", path: "Shared"),
        .testTarget(name: "ClockCoreTests", dependencies: ["ClockCore"], path: "Tests", resources: [.copy("CryptoFixture.json")])
    ],
    swiftLanguageModes: [.v5]
)
