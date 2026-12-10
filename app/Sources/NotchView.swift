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

/// 맥북의 검은 노치에 붙어 사는 표시. 노치와 같은 높이, 같은 검은색으로 양옆에 귀만 내밀어
/// 노치가 조금 넓어진 것처럼 보인다. 메뉴 막대 아래로는 내려가지 않는다.
/// 왼쪽 귀에는 마스코트, 오른쪽 귀에는 지금 하는 일 한마디.
struct NotchView: View {
    @ObservedObject var model: HUDModel
    let notchWidth: CGFloat
    let barHeight: CGFloat

    private let ear: CGFloat = 50
    private var active: Bool { model.phase != .idle && model.phase != .offline }

    var body: some View {
        HStack(spacing: 0) {
            icon.frame(width: ear, height: barHeight)
            Color.clear.frame(width: notchWidth, height: barHeight)
            status.frame(width: ear, height: barHeight)
        }
        .background(Color.black)
        .clipShape(
            UnevenRoundedRectangle(
                topLeadingRadius: 0, bottomLeadingRadius: 11,
                bottomTrailingRadius: 11, topTrailingRadius: 0, style: .continuous
            )
        )
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .animation(.spring(response: 0.38, dampingFraction: 0.8), value: model.phase)
        .animation(.easeOut(duration: 0.18), value: model.activity)
    }

    // 귀 달린 꼬마 맥. 눈 모양으로 지금 상태를 알려 준다.
    private var icon: some View {
        Mascot(phase: model.phase, level: model.level)
            .frame(width: 24, height: 24)
    }

    @ViewBuilder private var status: some View {
        if active {
            Text(model.activity)
                .font(.system(size: 10.5, weight: .medium))
                .foregroundStyle(.white.opacity(0.92))
                .lineLimit(1)
                .minimumScaleFactor(0.75)
                .padding(.trailing, 6)
                .transition(.opacity)
        } else {
            Circle()
                .fill(model.phase == .offline ? AnyShapeStyle(Color.white.opacity(0.25)) : AnyShapeStyle(aurora))
                .frame(width: 5.5, height: 5.5)
                .transition(.opacity)
        }
    }
}
