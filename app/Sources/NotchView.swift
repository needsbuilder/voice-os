import SwiftUI

private let violet = Color(red: 0.66, green: 0.59, blue: 1.0)
private let green = Color(red: 0.36, green: 0.83, blue: 0.5)
private let blue = Color(red: 0.42, green: 0.68, blue: 1.0)
private let orange = Color(red: 1.0, green: 0.56, blue: 0.3)
private let dim = Color.white.opacity(0.52)

/// 화면 맨 위 노치에서 자라나는 검은 섬. 쉴 때는 노치 양옆의 작은 귀만 보인다.
struct NotchView: View {
    @ObservedObject var model: HUDModel
    let notchWidth: CGFloat
    let notchHeight: CGFloat

    private var width: CGFloat { model.expanded ? 660 : notchWidth + 116 }

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                ears
                if model.expanded {
                    detail
                        .padding(.horizontal, 22)
                        .padding(.top, 8)
                        .padding(.bottom, 18)
                        .transition(.opacity.combined(with: .move(edge: .top)))
                }
            }
            .frame(width: width, alignment: .topLeading)
            .background(Color.black)
            .clipShape(
                UnevenRoundedRectangle(
                    topLeadingRadius: 0,
                    bottomLeadingRadius: model.expanded ? 26 : 13,
                    bottomTrailingRadius: model.expanded ? 26 : 13,
                    topTrailingRadius: 0,
                    style: .continuous
                )
            )
            .shadow(color: .black.opacity(model.expanded ? 0.35 : 0), radius: 22, y: 10)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .animation(.spring(response: 0.42, dampingFraction: 0.78), value: model.expanded)
        .animation(.easeOut(duration: 0.2), value: model.phase)
    }

    // 노치 양옆: 왼쪽은 소리 막대, 오른쪽은 지금 상태
    private var ears: some View {
        HStack(spacing: 0) {
            Bars(level: model.level, phase: model.phase)
                .frame(width: 30, height: 16)
                .padding(.leading, 16)
            if model.expanded {
                Text("Voice OS")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(.white)
                    .padding(.leading, 10)
            }
            Spacer(minLength: 0)
            if model.expanded {
                Text(model.phase.label.isEmpty ? (model.pushToTalk ? "⌃⌥Space" : "항상 듣기") : model.phase.label)
                    .font(.system(size: 12.5, weight: .medium))
                    .foregroundStyle(model.phase == .hearing ? orange : dim)
                    .padding(.trailing, 10)
            }
            Circle()
                .fill(dotColor)
                .frame(width: 7, height: 7)
                .padding(.trailing, 17)
        }
        .frame(height: notchHeight)
    }

    private var dotColor: Color {
        switch model.phase {
        case .offline: return Color.white.opacity(0.25)
        case .idle: return green
        case .hearing: return orange
        default: return violet
        }
    }

    private var detail: some View {
        VStack(alignment: .leading, spacing: 9) {
            if !model.userText.isEmpty {
                Text("“\(model.userText)”")
                    .font(.system(size: 14.5))
                    .foregroundStyle(dim)
                    .lineLimit(2)
            } else if model.phase == .hearing {
                Text("말씀하세요")
                    .font(.system(size: 14.5))
                    .foregroundStyle(dim)
            }

            if !model.qwenLine.isEmpty || !model.autoragLine.isEmpty || !model.macLine.isEmpty {
                VStack(alignment: .leading, spacing: 5) {
                    if !model.qwenLine.isEmpty {
                        LayerRow(tag: "Qwen", color: violet, main: model.qwenModel, sub: model.qwenLine)
                    }
                    if !model.autoragLine.isEmpty {
                        LayerRow(tag: "AutoRAG", color: green, main: model.autoragLine, sub: model.autoragResult)
                    }
                    if !model.macLine.isEmpty {
                        LayerRow(tag: "macOS", color: blue, main: model.macLine, sub: model.macDone ? "✓" : "")
                    }
                }
                .padding(.vertical, 2)
            }

            if !model.answer.isEmpty {
                Text(model.answer)
                    .font(.system(size: 17, weight: .medium))
                    .foregroundStyle(.white)
                    .lineSpacing(3)
                    .lineLimit(4)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// 한 계층이 한 일 한 줄: [이름표] 모델이나 명령 · 결과
private struct LayerRow: View {
    let tag: String
    let color: Color
    let main: String
    let sub: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(tag)
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(color)
                .frame(width: 62, alignment: .leading)
            Text(main)
                .font(.system(size: 12.5, design: .monospaced))
                .foregroundStyle(.white.opacity(0.92))
                .lineLimit(1)
                .truncationMode(.middle)
                .layoutPriority(1)
            if !sub.isEmpty {
                Text(sub)
                    .font(.system(size: 12.5))
                    .foregroundStyle(dim)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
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
                    Capsule()
                        .fill(color)
                        .frame(width: 3, height: height(index, t))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private var color: Color {
        switch phase {
        case .hearing: return orange
        case .offline: return Color.white.opacity(0.3)
        default: return .white
        }
    }

    private func height(_ index: Int, _ t: Double) -> CGFloat {
        let shape: [CGFloat] = [0.45, 0.8, 1.0, 0.7, 0.4]
        switch phase {
        case .hearing:
            return 3 + min(1, level * 3.2) * 13 * shape[index]
        case .speaking, .thinking, .working:
            let speed = phase == .speaking ? 7.0 : 3.0
            let wave = (sin(t * speed + Double(index) * 0.9) + 1) / 2
            return 3 + CGFloat(wave) * 11 * shape[index]
        default:
            return 3 + 5 * shape[index]
        }
    }
}
