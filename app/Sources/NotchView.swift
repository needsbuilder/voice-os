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

/// 노치 바로 아래가 마스코트의 놀이터다. 검은 배경도 글자도 그리지 않는다. 노치는 원래 크기 그대로고,
/// 그 밑에서 22pt짜리 마스코트 하나만 뛰어다닌다. 지금 무엇을 하는지는 몸짓과 눈이 말한다.
struct NotchView: View {
    @ObservedObject var model: HUDModel
    let notchWidth: CGFloat
    let barHeight: CGFloat
    /// 마스코트가 노는 띠의 높이 (노치 아래)
    static let playHeight: CGFloat = 30
    private let size: CGFloat = 22

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            let pose = model.choreographer.pose(
                phase: model.phase, level: model.level, time: t, width: notchWidth, ear: size + 4)
            let ground = barHeight + size / 2 + 2
            ZStack(alignment: .topLeading) {
                Color.clear
                Mascot(phase: model.phase, level: model.level, mood: pose.mood)
                    .frame(width: size, height: size)
                    .scaleEffect(x: pose.scaleX, y: pose.scaleY, anchor: .bottom)
                    .rotationEffect(.degrees(pose.angle))
                    .shadow(color: .black.opacity(0.22), radius: 2, y: 1)
                    .position(x: pose.x, y: ground + pose.y)
                if pose.dozing {
                    // 낮잠: 작은 z가 떠오른다
                    let p = (t.truncatingRemainder(dividingBy: 2.2)) / 2.2
                    Text("z")
                        .font(.system(size: 9, weight: .heavy, design: .rounded))
                        .foregroundStyle(Mascot.body.opacity(1 - p))
                        .position(x: pose.x + 12 + p * 4, y: ground - 8 - p * 6)
                }
            }
            .frame(width: notchWidth, height: barHeight + Self.playHeight)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
}
