import SwiftUI

/// 노치 상태 바 + 아래로 부드럽게 펼쳐지는 말풍선.
/// 노치 폭은 항상 고정하고, 상태마다 색깔과 고유 애니메이션(파동·바운스·회전 링·이퀄라이저)을 다르게 보여 준다.
struct NotchView: View {
    @ObservedObject var model: HUDModel
    let notchWidth: CGFloat
    let barHeight: CGFloat
    static let ear: CGFloat = 32
    private let mascotSize: CGFloat = 24
    // 노치 크기가 들쑥날쑥하지 않게 항상 같은 폭으로 고정
    private let leftEar: CGFloat = 52
    private let rightEar: CGFloat = 92

    private var active: Bool { model.phase != .idle && !model.activity.isEmpty }
    private var statusText: String { active ? model.activity : "대기 중" }

    private var statusColor: Color {
        switch model.phase {
        case .hearing: return Color(red: 0.14, green: 0.90, blue: 0.55)   // 에메랄드 민트
        case .thinking: return Color(red: 1.00, green: 0.76, blue: 0.22)  // 앰버 골드
        case .working: return Color(red: 0.68, green: 0.52, blue: 1.00)   // 일렉트릭 바이올렛
        case .speaking: return Color(red: 0.24, green: 0.76, blue: 1.00)  // 스카이 블루
        case .offline: return Color(red: 0.98, green: 0.45, blue: 0.52)   // 코랄 레드
        case .idle: return Color(white: 0.50)                             // 차분한 회색
        }
    }

    var body: some View {
        VStack(spacing: 8) {
            notchBar
            if model.bubbleVisible && (!model.replyText.isEmpty || !model.userText.isEmpty) {
                speechBubble
                    .transition(.opacity.combined(with: .move(edge: .top)).combined(with: .scale(scale: 0.95, anchor: .top)))
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .animation(.spring(response: 0.30, dampingFraction: 0.82), value: model.phase)
        .animation(.spring(response: 0.30, dampingFraction: 0.82), value: model.bubbleVisible)
        .animation(.easeOut(duration: 0.16), value: model.activity)
    }

    private var notchBar: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            let compactWidth = notchWidth + Self.ear * 2
            let pose = model.choreographer.pose(
                phase: model.phase, level: model.level, time: t, width: compactWidth, ear: Self.ear)
            let slotSide: CGFloat = 104

            ZStack(alignment: .top) {
                // 검은 노치 배경 + 활성 시 상태 색의 은은한 하단 엣지 글로우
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

                // 항상 왼쪽 귀에 마스코트(+듣는 중 파형), 오른쪽 귀에 상태별 고유 애니메이션 + 라벨
                HStack(spacing: 0) {
                    // 왼쪽 귀: 상태별 미니 아이콘 + 마스코트
                    HStack(spacing: 5) {
                        Spacer(minLength: 0)
                        LeftStateBadge(phase: model.phase, level: model.level, time: t, color: statusColor)
                        ZStack(alignment: .topTrailing) {
                            Mascot(phase: model.phase, level: model.level, mood: active ? .auto : pose.mood)
                                .frame(width: mascotSize, height: mascotSize)
                                .scaleEffect(x: pose.scaleX, y: pose.scaleY, anchor: .bottom)
                                .rotationEffect(.degrees(active ? 0 : pose.angle))
                                .offset(y: pose.y * 0.7)
                            if !active && pose.dozing {
                                let p = (t.truncatingRemainder(dividingBy: 2.2)) / 2.2
                                Text("z")
                                    .font(.system(size: 8, weight: .heavy, design: .rounded))
                                    .foregroundStyle(.white.opacity(0.9 * (1 - p)))
                                    .offset(x: 3 + p * 2, y: -3 - p * 4)
                            }
                        }
                    }
                    .padding(.trailing, 5)
                    .frame(width: slotSide, height: barHeight)

                    // 물리 노치 영역 (비워 둠)
                    Color.clear
                        .frame(width: notchWidth, height: barHeight)

                    // 오른쪽 귀: 상태별 고유 애니메이션 + 상태 색 텍스트
                    HStack(spacing: 6) {
                        StatusIndicator(phase: model.phase, level: model.level, time: t, color: statusColor)
                        Text(statusText)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(active ? statusColor.opacity(0.95) : Color.white.opacity(0.42))
                            .lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .padding(.leading, 8)
                    .frame(width: slotSide, height: barHeight)
                }
                .frame(width: slotSide * 2 + notchWidth, height: barHeight)
            }
        }
        .frame(height: barHeight)
    }

    private var speechBubble: some View {
        VStack(alignment: .center, spacing: 6) {
            if !model.userText.isEmpty {
                HStack(spacing: 6) {
                    Text("“\(model.userText)”")
                        .font(.system(size: model.replyText.isEmpty ? 14 : 12.5, weight: .medium))
                        .foregroundStyle(.white.opacity(model.replyText.isEmpty ? 0.92 : 0.62))
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                    if !model.engineTag.isEmpty && !model.replyText.isEmpty {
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
            }
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .frame(minWidth: 200, maxWidth: 420, alignment: .center)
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

/// 상태별 고유 애니메이션 인디케이터 (16x14 고정 슬롯)
private struct StatusIndicator: View {
    let phase: Phase
    let level: CGFloat
    let time: Double
    let color: Color

    var body: some View {
        ZStack {
            switch phase {
            case .hearing:
                // 민트 동심원 레이더 파동
                let p = (time * 1.35).truncatingRemainder(dividingBy: 1.0)
                Circle()
                    .stroke(color.opacity(1.0 - p), lineWidth: 1.5)
                    .frame(width: 6 + 9 * p, height: 6 + 9 * p)
                Circle()
                    .fill(color)
                    .frame(width: 6.5, height: 6.5)
                    .shadow(color: color.opacity(0.9), radius: 3)

            case .thinking:
                // 앰버 점 3개 순차 바운스
                HStack(spacing: 2.5) {
                    ForEach(0..<3, id: \.self) { i in
                        let y = -abs(sin(time * 5.5 - Double(i) * 0.7)) * 4.0
                        Circle()
                            .fill(color)
                            .frame(width: 3.5, height: 3.5)
                            .offset(y: y + 1.5)
                    }
                }

            case .working:
                // 바이올렛 회전 스피너 링
                Circle()
                    .trim(from: 0.08, to: 0.78)
                    .stroke(color, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                    .frame(width: 11, height: 11)
                    .rotationEffect(.degrees((time * 320).truncatingRemainder(dividingBy: 360)))
                    .shadow(color: color.opacity(0.7), radius: 2)

            case .speaking:
                // 스카이 블루 4칸 이퀄라이저 막대
                HStack(spacing: 1.8) {
                    ForEach(0..<4, id: \.self) { i in
                        let wave = 0.25 + 0.75 * abs(sin(time * 8.5 + Double(i) * 1.1))
                        Capsule()
                            .fill(color)
                            .frame(width: 2.2, height: CGFloat(3.5 + 9.0 * wave))
                    }
                }

            case .offline:
                // 코랄 느린 깜빡임
                let blink = 0.3 + 0.7 * abs(sin(time * 2.4))
                Circle()
                    .fill(color)
                    .frame(width: 6.5, height: 6.5)
                    .opacity(blink)

            case .idle:
                // 대기 중 은은한 숨쉬기 점
                let breathe = 0.28 + 0.22 * sin(time * 1.8)
                Circle()
                    .fill(color)
                    .frame(width: 6, height: 6)
                    .opacity(breathe)
            }
        }
        .frame(width: 16, height: 14)
    }
}

/// 왼쪽 귀 마스코트 옆 상태별 미니 아이콘 (듣는 중: 파형, 생각 중: 반짝이는 전구, 작업 중: 도는 톱니, 답하는 중: 말풍선)
private struct LeftStateBadge: View {
    let phase: Phase
    let level: CGFloat
    let time: Double
    let color: Color

    var body: some View {
        switch phase {
        case .hearing:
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

        case .thinking:
            let glow = 0.65 + 0.35 * sin(time * 5.0)
            Image(systemName: "lightbulb.fill")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(color)
                .shadow(color: color.opacity(glow), radius: 4)
                .scaleEffect(0.95 + 0.1 * glow)
                .frame(width: 14, height: 14)

        case .working:
            Image(systemName: "gearshape.fill")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(color)
                .rotationEffect(.degrees((time * 160).truncatingRemainder(dividingBy: 360)))
                .frame(width: 14, height: 14)

        case .speaking:
            let pulse = 0.9 + 0.14 * abs(sin(time * 7.5))
            Image(systemName: "bubble.left.fill")
                .font(.system(size: 10.5, weight: .bold))
                .foregroundStyle(color)
                .scaleEffect(pulse)
                .frame(width: 14, height: 14)

        default:
            EmptyView()
        }
    }
}
