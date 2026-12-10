import SwiftUI

/// Voice OS의 마스코트: 귀가 달린 꼬마 맥. 1984년 매킨토시 아이콘처럼 16x16 한 가지 색 도트로 그린다.
/// 화면 속 얼굴이 곧 상태 표시다. 들을 때는 눈이 커지고, 생각할 때는 굴리고, 말할 때는 입이 움직인다.
struct Mascot: View {
    /// 몸짓에 따라 얼굴을 따로 정하고 싶을 때
    enum Mood: Equatable {
        case auto
        case closed
        case happy
        case look(CGFloat)
    }

    let phase: Phase
    let level: CGFloat
    var mood: Mood = .auto
    var color: Color = Color(red: 0.96, green: 0.95, blue: 0.94)

    // 몸: 귀 두 개가 달린 속이 찬 모니터와 발. '#'은 몸, 's'는 어두운 화면, '-'는 디스크 넣는 틈.
    private static let rows = [
        "..#..........#..",
        ".###........###.",
        ".####......####.",
        "################",
        "################",
        "##ssssssssssss##",
        "##ssssssssssss##",
        "##ssssssssssss##",
        "##ssssssssssss##",
        "##ssssssssssss##",
        "##ssssssssssss##",
        "##ssssssssssss##",
        "################",
        "##########----##",
        "################",
        ".###........###.",
    ]

    private static func pixels(_ mark: Character) -> [(Int, Int)] {
        var found: [(Int, Int)] = []
        for (row, line) in rows.enumerated() {
            for (column, character) in line.enumerated() where character == mark {
                found.append((column, row))
            }
        }
        return found
    }

    private static let bodyPixels = pixels("#")

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 20)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            Canvas { g, size in
                let cell = min(size.width, size.height) / 16
                let originX = (size.width - cell * 16) / 2
                let originY = (size.height - cell * 16) / 2
                // 몸과 얼굴만 칠한다. 화면과 틈은 비워 두어 바탕의 검은색이 비친다.
                var path = Path()
                for (column, row) in Mascot.bodyPixels + face(t) {
                    path.addRect(CGRect(
                        x: originX + CGFloat(column) * cell, y: originY + CGFloat(row) * cell,
                        width: cell + 0.02, height: cell + 0.02))
                }
                g.fill(path, with: .color(phase == .offline ? color.opacity(0.45) : color))
            }
        }
    }

    // 얼굴 도트(어두운 화면 위의 밝은 점): 눈은 6~7행, 입은 9~10행
    private func face(_ t: Double) -> [(Int, Int)] {
        let smile = [(5, 9), (10, 9), (6, 10), (7, 10), (8, 10), (9, 10)]
        let flat = [(6, 10), (7, 10), (8, 10), (9, 10)]
        let dashes = [(4, 7), (5, 7), (10, 7), (11, 7)]
        func eyes(_ dx: Int = 0) -> [(Int, Int)] { [(5 + dx, 6), (5 + dx, 7), (10 + dx, 6), (10 + dx, 7)] }

        switch mood {
        case .closed:
            return dashes + [(7, 10), (8, 10)]
        case .happy:
            return [(4, 7), (5, 6), (6, 7), (9, 7), (10, 6), (11, 7)] + smile
        case .look(let dx):
            return eyes(Int((dx / 3).rounded())) + smile
        case .auto:
            break
        }

        switch phase {
        case .offline:
            return dashes + [(7, 10), (8, 10)]
        case .idle:
            // 가끔 깜빡인다
            return (t.truncatingRemainder(dividingBy: 4.2) < 0.14 ? dashes : eyes()) + smile
        case .hearing:
            // 귀 기울이는 큰 눈, 목소리가 크면 입도 벌어진다
            let big = [(5, 6), (6, 6), (5, 7), (6, 7), (9, 6), (10, 6), (9, 7), (10, 7)]
            return big + (level > 0.02 ? [(7, 9), (8, 9), (7, 10), (8, 10)] : [(7, 10), (8, 10)])
        case .thinking:
            // 눈을 좌우로 굴린다
            return eyes([-1, 0, 1, 0][Int(t * 2.5) % 4]) + flat
        case .working:
            // 가늘게 뜨고 바삐 살핀다
            let dx = [-1, 0, 1, 0][Int(t * 5) % 4]
            return [(4 + dx, 7), (5 + dx, 7), (10 + dx, 7), (11 + dx, 7)] + flat
        case .speaking:
            // 말하는 입
            let open = Int(t * 7) % 2 == 0
            return eyes() + (open ? [(6, 9), (7, 9), (8, 9), (9, 9), (6, 10), (7, 10), (8, 10), (9, 10)] : smile)
        }
    }
}
