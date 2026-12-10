import SwiftUI

/// 앱 아이콘과 같은 파랑보라에서 코랄로 가는 빛
private let aurora = LinearGradient(
    colors: [
        Color(red: 0.44, green: 0.55, blue: 1.0),
        Color(red: 0.64, green: 0.48, blue: 1.0),
        Color(red: 0.97, green: 0.5, blue: 0.72),
        Color(red: 1.0, green: 0.54, blue: 0.3),
    ],
    startPoint: .leading, endPoint: .trailing
)

/// 노치가 아래로 살짝 자란 것처럼 같은 검은색 띠를 잇대고, 마스코트는 그 안에서 논다.
/// 너비는 노치를 넘지 않고, 글자는 없다. 지금 무엇을 하는지는 몸짓과 눈이 말한다.
struct NotchView: View {
    @ObservedObject var model: HUDModel
    let notchWidth: CGFloat
    let barHeight: CGFloat
    /// 노치 아래로 잇대는 띠의 높이
    static let playHeight: CGFloat = 24
    private let size: CGFloat = 20

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            let pose = model.choreographer.pose(
                phase: model.phase, level: model.level, time: t, width: notchWidth, ear: size + 12)
            let ground = barHeight + Self.playHeight / 2 - 1
            ZStack(alignment: .topLeading) {
                Color.black
                Mascot(phase: model.phase, level: model.level, mood: pose.mood)
                    .frame(width: size, height: size)
                    .scaleEffect(x: pose.scaleX, y: pose.scaleY, anchor: .bottom)
                    .rotationEffect(.degrees(pose.angle))
                    .position(x: pose.x, y: ground + pose.y)
                if pose.dozing {
                    // 낮잠: 작은 z가 떠오른다
                    let p = (t.truncatingRemainder(dividingBy: 2.2)) / 2.2
                    Text("z")
                        .font(.system(size: 8, weight: .heavy, design: .rounded))
                        .foregroundStyle(.white.opacity(0.9 * (1 - p)))
                        .position(x: pose.x + 11 + p * 3, y: ground - 5 - p * 6)
                }
            }
            .frame(width: notchWidth, height: barHeight + Self.playHeight)
            .clipShape(
                UnevenRoundedRectangle(
                    topLeadingRadius: 0, bottomLeadingRadius: 12,
                    bottomTrailingRadius: 12, topTrailingRadius: 0, style: .continuous
                )
            )
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
}
