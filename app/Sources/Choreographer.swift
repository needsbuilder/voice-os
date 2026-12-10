import SwiftUI

/// 마스코트의 한 순간의 몸짓
struct Pose {
    var x: CGFloat = 0
    var y: CGFloat = 0
    var angle: Double = 0
    var scaleX: CGFloat = 1
    var scaleY: CGFloat = 1
    var mood: Mascot.Mood = .auto
    var dozing = false
}

/// 마스코트가 노치에서 어떻게 노는지 정한다. 쉴 때는 노치 양옆을 오가며 놀고,
/// 일할 때는 하는 일을 몸으로 보여 준다: 들을 때는 쫑긋, 찾을 때는 노치 뒤로 뛰어다니고, 말할 때는 통통.
final class Choreographer {
    private var x: CGFloat?
    private var lastTime: Double = 0
    private var phase: Phase = .offline
    private var since: Double = 0
    private var celebrate = false
    private var workFromLeft = true

    func pose(phase now: Phase, level: CGFloat, time t: Double, width: CGFloat, ear: CGFloat) -> Pose {
        let left = ear / 2
        let right = width - ear / 2
        if now != phase {
            // 일을 마치고 쉬러 돌아올 때는 한 번 폴짝 뛴다
            celebrate = now == .idle && (phase == .speaking || phase == .working)
            phase = now
            since = t
            workFromLeft = (x ?? left) < width / 2
        }
        let age = t - since
        var pose = Pose()
        var target = left
        var speed: CGFloat = 130

        switch now {
        case .offline:
            pose.mood = .closed
            pose.scaleY = 1 + CGFloat(sin(t * 1.6)) * 0.03
        case .hearing:
            // 가까운 귀로 달려가 쫑긋 서서 듣는다
            target = nearest(left, right)
            speed = 320
            pose.scaleY = 1.1 + min(1, level * 3.2) * 0.1
            pose.scaleX = 0.96
            pose.y = -min(1, level * 3.2) * 2.5
        case .thinking:
            target = nearest(left, right)
            pose.angle = sin(t * 2.6) * 11
            pose.y = -1
        case .working:
            // 노치 뒤로 사라졌다 반대편으로 나오며 찾아다닌다
            let leg = Int(age / 1.35)
            let outward = leg % 2 == 0
            target = outward == workFromLeft ? right : left
            speed = 260
            pose.y = -abs(CGFloat(sin(t * 16))) * 2.6
            pose.angle = (target > (x ?? left) ? 1 : -1) * 9
        case .speaking:
            target = nearest(left, right)
            let beat = CGFloat(sin(t * 8.5))
            pose.y = -abs(beat) * 2.4
            pose.scaleY = 1 + beat * 0.07
            pose.scaleX = 1 - beat * 0.05
        case .idle:
            if celebrate && age < 0.75 {
                // 폴짝 뛰며 한 바퀴
                let p = age / 0.75
                target = x ?? left
                pose.y = -CGFloat(sin(p * .pi)) * 7
                pose.angle = p * 360
                pose.mood = .happy
                break
            }
            // 26초짜리 하루: 앉아 있기 → 건너가기 → 두리번 → 폴짝 → 돌아오기 → 하품 → 낮잠
            let day = (age - (celebrate ? 0.75 : 0)).truncatingRemainder(dividingBy: 26)
            switch day {
            case ..<4:
                target = left
                pose.scaleY = 1 + CGFloat(sin(t * 2)) * 0.025
            case ..<7.5:
                target = right
                pose.y = -abs(CGFloat(sin(t * 11))) * 2.2
                pose.angle = sin(t * 11) * 7
            case ..<11.5:
                target = right
                pose.mood = .look(CGFloat(sin((day - 7.5) * 2.2)) * 6)
                if day > 9.4 && day < 9.9 {
                    let p = (day - 9.4) / 0.5
                    pose.y = -CGFloat(sin(p * .pi)) * 6
                    pose.scaleY = 1 + CGFloat(sin(p * .pi)) * 0.12
                }
            case ..<15:
                target = left
                pose.y = -abs(CGFloat(sin(t * 11))) * 2.2
                pose.angle = -sin(t * 11) * 7
            case ..<17.5:
                target = left
                // 하품: 길게 늘어났다 돌아온다
                let p = max(0, (day - 15.6) / 1.2)
                if p < 1 { pose.scaleY = 1 + CGFloat(sin(p * .pi)) * 0.16; pose.mood = p > 0.15 ? .closed : .auto }
            default:
                target = left
                pose.mood = .closed
                pose.dozing = true
                pose.scaleY = 1 + CGFloat(sin(t * 1.5)) * 0.04
                pose.angle = 6
            }
        }

        // 목표 자리까지 정해진 빠르기로 걸어간다
        let dt = CGFloat(min(0.1, max(0, t - lastTime)))
        lastTime = t
        var current = x ?? left
        let gap = target - current
        let step = speed * dt
        current += abs(gap) <= step ? gap : (gap > 0 ? step : -step)
        x = current
        pose.x = current
        if abs(gap) > 1.5 && now != .working && pose.y == 0 {
            pose.y = -abs(CGFloat(sin(t * 12))) * 2
        }
        return pose
    }

    private func nearest(_ left: CGFloat, _ right: CGFloat) -> CGFloat {
        guard let x else { return left }
        return abs(x - left) <= abs(x - right) ? left : right
    }
}
