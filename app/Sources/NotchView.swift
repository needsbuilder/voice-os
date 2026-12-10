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

/// 맥북의 검은 노치에 붙어 사는 표시. 노치와 같은 높이, 같은 검은색으로 양옆에 작은 귀만 내민다.
/// 그 위에서 마스코트가 논다. 글자는 없다. 지금 무엇을 하는지는 마스코트의 몸짓과 눈이 말한다.
struct NotchView: View {
    @ObservedObject var model: HUDModel
    let notchWidth: CGFloat
    let barHeight: CGFloat
    static let ear: CGFloat = 30

    private var width: CGFloat { notchWidth + Self.ear * 2 }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            let pose = model.choreographer.pose(
                phase: model.phase, level: model.level, time: t, width: width, ear: Self.ear)
            ZStack(alignment: .topLeading) {
                Color.black
                Mascot(phase: model.phase, level: model.level, mood: pose.mood)
                    .frame(width: 22, height: 22)
                    .scaleEffect(x: pose.scaleX, y: pose.scaleY, anchor: .bottom)
                    .rotationEffect(.degrees(pose.angle))
                    .position(x: pose.x, y: barHeight / 2 + 1 + pose.y)
                if pose.dozing {
                    // 낮잠: 작은 z가 떠오른다
                    let p = (t.truncatingRemainder(dividingBy: 2.2)) / 2.2
                    Text("z")
                        .font(.system(size: 8, weight: .bold, design: .rounded))
                        .foregroundStyle(.white.opacity(0.85 * (1 - p)))
                        .position(x: pose.x + 9 + p * 3, y: barHeight / 2 - 4 - p * 7)
                }
            }
            .frame(width: width, height: barHeight)
            .clipShape(
                UnevenRoundedRectangle(
                    topLeadingRadius: 0, bottomLeadingRadius: 10,
                    bottomTrailingRadius: 10, topTrailingRadius: 0, style: .continuous
                )
            )
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
}
