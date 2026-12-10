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
/// 왼쪽 귀에는 소리를 따라 움직이는 아이콘, 오른쪽 귀에는 지금 하는 일 한마디.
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

    // Rex 탭의 아이콘처럼 작은 그라데이션 타일, 그 안에서 막대가 소리를 따라 움직인다
    private var icon: some View {
        RoundedRectangle(cornerRadius: 5, style: .continuous)
            .fill(aurora)
            .frame(width: 22, height: 16)
            .overlay(Bars(level: model.level, phase: model.phase))
            .opacity(model.phase == .offline ? 0.4 : 1)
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

/// 소리 막대 다섯 개. 들을 때는 마이크 크기를, 답할 때는 물결을 따라 움직인다.
private struct Bars: View {
    let level: CGFloat
    let phase: Phase

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            HStack(spacing: 1.6) {
                ForEach(0..<5, id: \.self) { index in
                    Capsule().fill(Color.white).frame(width: 1.8, height: height(index, t))
                }
            }
        }
    }

    private func height(_ index: Int, _ t: Double) -> CGFloat {
        let shape: [CGFloat] = [0.45, 0.8, 1.0, 0.7, 0.4]
        switch phase {
        case .hearing:
            return 2.5 + min(1, level * 3.2) * 9 * shape[index]
        case .speaking:
            return 2.5 + CGFloat((sin(t * 7 + Double(index) * 0.9) + 1) / 2) * 8.5 * shape[index]
        case .thinking, .working:
            return 2.5 + CGFloat((sin(t * 3.2 + Double(index) * 0.7) + 1) / 2) * 5.5 * shape[index]
        default:
            return 2.5 + 4.5 * shape[index]
        }
    }
}
