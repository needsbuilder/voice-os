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

/// 노치 그 자체. 크기는 늘 노치만 하고, 양옆 귀에 소리 막대와 지금 하는 일 한마디만 있다.
struct NotchView: View {
    @ObservedObject var model: HUDModel
    let notchWidth: CGFloat
    let notchHeight: CGFloat

    private let ear: CGFloat = 66
    private var active: Bool { model.phase != .idle && model.phase != .offline }

    var body: some View {
        VStack(spacing: 0) {
            ZStack(alignment: .bottom) {
                // 일하는 동안 노치 아래로 번지는 옅은 빛
                Capsule()
                    .fill(aurora)
                    .frame(width: notchWidth + ear * 2 - 36, height: 7)
                    .blur(radius: 9)
                    .opacity(glow)
                    .offset(y: 3)

                HStack(spacing: 0) {
                    Bars(level: model.level, phase: model.phase)
                        .frame(width: ear, height: notchHeight)
                    Color.clear.frame(width: notchWidth)
                    status
                        .frame(width: ear, height: notchHeight)
                }
                .background(Color.black)
                .clipShape(
                    UnevenRoundedRectangle(
                        topLeadingRadius: 0, bottomLeadingRadius: 12,
                        bottomTrailingRadius: 12, topTrailingRadius: 0, style: .continuous
                    )
                )
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .animation(.spring(response: 0.38, dampingFraction: 0.8), value: model.phase)
        .animation(.easeOut(duration: 0.18), value: model.activity)
    }

    private var glow: Double {
        switch model.phase {
        case .hearing: return 0.45 + min(0.5, Double(model.level) * 3)
        case .speaking: return 0.8
        case .thinking, .working: return 0.55
        default: return 0
        }
    }

    @ViewBuilder private var status: some View {
        if active {
            Text(model.activity)
                .font(.system(size: 11.5, weight: .medium))
                .foregroundStyle(.white.opacity(0.92))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .transition(.opacity)
        } else {
            Circle()
                .fill(model.phase == .offline ? AnyShapeStyle(Color.white.opacity(0.28)) : AnyShapeStyle(aurora))
                .frame(width: 6.5, height: 6.5)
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
            HStack(spacing: 3) {
                ForEach(0..<5, id: \.self) { index in
                    Capsule().frame(width: 3, height: height(index, t))
                }
            }
            .foregroundStyle(phase == .idle || phase == .offline ? AnyShapeStyle(Color.white.opacity(phase == .idle ? 0.8 : 0.3)) : AnyShapeStyle(aurora))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func height(_ index: Int, _ t: Double) -> CGFloat {
        let shape: [CGFloat] = [0.45, 0.8, 1.0, 0.7, 0.4]
        switch phase {
        case .hearing:
            return 3 + min(1, level * 3.2) * 14 * shape[index]
        case .speaking:
            return 3 + CGFloat((sin(t * 7 + Double(index) * 0.9) + 1) / 2) * 12 * shape[index]
        case .thinking, .working:
            return 3 + CGFloat((sin(t * 3.2 + Double(index) * 0.7) + 1) / 2) * 8 * shape[index]
        default:
            return 3 + 6 * shape[index]
        }
    }
}
