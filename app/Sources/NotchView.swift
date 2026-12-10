import SwiftUI

/// 노치 상태 바 + 아래로 부드럽게 펼쳐지는 말풍선.
/// 물리 노치는 화면 정중앙(notchWidth)에 고정하고, 왼쪽 귀에 마스코트, 오른쪽 귀에 현재 상태("듣는 중", "작업 중", "답하는 중")를 띄운다.
struct NotchView: View {
    @ObservedObject var model: HUDModel
    let notchWidth: CGFloat
    let barHeight: CGFloat
    static let ear: CGFloat = 32
    private let mascotSize: CGFloat = 24

    private var active: Bool { model.phase != .idle && !model.activity.isEmpty }
    private var leftEar: CGFloat { model.phase == .hearing ? 52 : Self.ear }
    private var rightEar: CGFloat { active ? 92 : Self.ear }

    private var statusColor: Color {
        switch model.phase {
        case .hearing: return Color(red: 0.22, green: 0.87, blue: 0.56)
        case .thinking, .working: return Color(red: 0.68, green: 0.58, blue: 1.0)
        case .speaking: return Color(red: 0.38, green: 0.72, blue: 1.0)
        case .offline: return Color(white: 0.55)
        case .idle: return .clear
        }
    }

    var body: some View {
        VStack(spacing: 8) {
            notchBar
            if model.bubbleVisible && (!model.replyText.isEmpty || !model.userText.isEmpty || active) {
                speechBubble
                    .transition(.opacity.combined(with: .move(edge: .top)).combined(with: .scale(scale: 0.95, anchor: .top)))
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .animation(.spring(response: 0.32, dampingFraction: 0.82), value: model.phase)
        .animation(.spring(response: 0.32, dampingFraction: 0.82), value: model.bubbleVisible)
        .animation(.easeOut(duration: 0.16), value: model.activity)
    }

    private var notchBar: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            let compactWidth = notchWidth + Self.ear * 2
            let pose = model.choreographer.pose(
                phase: model.phase, level: model.level, time: t, width: compactWidth, ear: Self.ear)
            let ground = barHeight / 2 + 2

            // 물리 노치를 정중앙에 고정하기 위해 양쪽 귀를 같은 최대 폭 슬롯에 대칭 배치
            let slotSide: CGFloat = 104
            ZStack(alignment: .top) {
                // 검은 노치 배경 (가운데 notchWidth는 고정, 좌우 귀만 바깥으로 확장)
                HStack(spacing: 0) {
                    Spacer(minLength: 0)
                        .frame(width: slotSide - leftEar)
                    UnevenRoundedRectangle(
                        topLeadingRadius: 0, bottomLeadingRadius: 11,
                        bottomTrailingRadius: 11, topTrailingRadius: 0, style: .continuous
                    )
                    .fill(Color.black)
                    .frame(width: leftEar + notchWidth + rightEar, height: barHeight)
                    Spacer(minLength: 0)
                        .frame(width: slotSide - rightEar)
                }
                .frame(width: slotSide * 2 + notchWidth, height: barHeight)

                // 대기 상태일 때: 마스코트가 양쪽 귀를 오가며 논다
                if !active {
                    ZStack(alignment: .topLeading) {
                        Mascot(phase: model.phase, level: model.level, mood: pose.mood)
                            .frame(width: mascotSize, height: mascotSize)
                            .scaleEffect(x: pose.scaleX, y: pose.scaleY, anchor: .bottom)
                            .rotationEffect(.degrees(pose.angle))
                            .position(x: pose.x, y: ground + pose.y)
                        if pose.dozing {
                            let p = (t.truncatingRemainder(dividingBy: 2.2)) / 2.2
                            Text("z")
                                .font(.system(size: 8, weight: .heavy, design: .rounded))
                                .foregroundStyle(.white.opacity(0.9 * (1 - p)))
                                .position(x: pose.x + 9 + p * 2, y: ground - 7 - p * 5)
                        }
                    }
                    .frame(width: compactWidth, height: barHeight)
                } else {
                    // 활성 상태: 왼쪽 귀에 마스코트(+파형), 오른쪽 귀에 상태 점 + 라벨
                    HStack(spacing: 0) {
                        // 왼쪽 귀 (노치 왼쪽 벽에 밀착)
                        HStack(spacing: 5) {
                            Spacer(minLength: 0)
                            if model.phase == .hearing {
                                MiniWaveform(level: model.level, time: t, color: statusColor)
                            }
                            Mascot(phase: model.phase, level: model.level, mood: .auto)
                                .frame(width: mascotSize, height: mascotSize)
                                .scaleEffect(x: pose.scaleX, y: pose.scaleY, anchor: .bottom)
                                .offset(y: pose.y * 0.7)
                        }
                        .padding(.trailing, 5)
                        .frame(width: slotSide, height: barHeight)

                        // 물리 노치 영역 (비워 둠)
                        Color.clear
                            .frame(width: notchWidth, height: barHeight)

                        // 오른쪽 귀 (노치 오른쪽 벽에 밀착): 상태 점 + 한국어 상태 라벨
                        HStack(spacing: 6) {
                            let pulse = 0.55 + 0.45 * sin(t * 5.2)
                            Circle()
                                .fill(statusColor)
                                .frame(width: 7, height: 7)
                                .shadow(color: statusColor.opacity(0.8), radius: 3)
                                .opacity(model.phase == .offline ? 0.5 : pulse)
                            Text(model.activity)
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(.white.opacity(0.95))
                                .lineLimit(1)
                            Spacer(minLength: 0)
                        }
                        .padding(.leading, 8)
                        .frame(width: slotSide, height: barHeight)
                    }
                    .frame(width: slotSide * 2 + notchWidth, height: barHeight)
                }
            }
        }
        .frame(height: barHeight)
    }

    private var speechBubble: some View {
        VStack(alignment: .center, spacing: 6) {
            if !model.userText.isEmpty || !model.engineTag.isEmpty {
                HStack(spacing: 6) {
                    if !model.userText.isEmpty {
                        Text("“\(model.userText)”")
                            .font(.system(size: 12.5, weight: .medium))
                            .foregroundStyle(.white.opacity(0.62))
                            .multilineTextAlignment(.center)
                            .lineLimit(2)
                    }
                    if !model.engineTag.isEmpty {
                        Text(model.engineTag)
                            .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                            .foregroundStyle(Color(red: 0.76, green: 0.70, blue: 1.0))
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(Color.white.opacity(0.09), in: Capsule())
                            .fixedSize()
                    }
                }
            }

            if !model.replyText.isEmpty {
                Text(model.replyText)
                    .font(.system(size: 14.5, weight: .semibold))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .lineSpacing(3)
                    .lineLimit(4)
                    .fixedSize(horizontal: false, vertical: true)
            } else if model.phase == .hearing {
                HStack(spacing: 7) {
                    Circle().fill(statusColor).frame(width: 6, height: 6)
                    Text(model.userText.isEmpty ? "듣고 있어요..." : "계속 말씀하세요...")
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundStyle(.white.opacity(0.88))
                }
            } else if active {
                HStack(spacing: 7) {
                    Circle().fill(statusColor).frame(width: 6, height: 6)
                    Text("\(model.activity)...")
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundStyle(.white.opacity(0.9))
                }
            }
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .frame(minWidth: 220, maxWidth: 420, alignment: .center)
        .background(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(Color(red: 0.07, green: 0.07, blue: 0.08).opacity(0.93))
                .overlay(
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.14), lineWidth: 1)
                )
                .shadow(color: .black.opacity(0.38), radius: 18, x: 0, y: 8)
        )
    }
}

/// 듣는 중일 때 왼쪽 귀에 뜨는 작은 3칸 실시간 파형
private struct MiniWaveform: View {
    let level: CGFloat
    let time: Double
    let color: Color

    var body: some View {
        HStack(spacing: 2) {
            ForEach(0..<3, id: \.self) { i in
                let wave = abs(sin(time * 9 + Double(i) * 1.15))
                let boost = min(1.0, Double(level) * 5.0)
                let h = 4 + (8 * max(0.25, boost) * wave)
                Capsule()
                    .fill(color)
                    .frame(width: 2.5, height: CGFloat(h))
            }
        }
        .frame(width: 14, height: 14)
    }
}
