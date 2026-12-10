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

/// 노치와 같은 높이, 같은 검은색으로 양옆에 작은 귀만 잇댄다. 화면 아래쪽은 가리지 않는다.
/// 마스코트는 두 귀를 오가며 놀고, 건너갈 때는 노치 뒤로 지나간다. 글자는 없다.
struct NotchView: View {
    @ObservedObject var model: HUDModel
    let notchWidth: CGFloat
    let barHeight: CGFloat
    static let ear: CGFloat = 30
    private let size: CGFloat = 21

    private var width: CGFloat { notchWidth + Self.ear * 2 }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            let pose = model.choreographer.pose(
                phase: model.phase, level: model.level, time: t, width: width, ear: Self.ear)
            let ground = barHeight / 2 + 2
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
                        .position(x: pose.x + 9 + p * 2, y: ground - 7 - p * 5)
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
