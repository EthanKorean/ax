import { AnswerBubble, type JudgedAnswer } from './AnswerBubble'
import { useStages } from './useStages'

/** 단계별 답 말풍선 목록. */
export function AnswerList({ answers, answerable }: { answers: JudgedAnswer[]; answerable: boolean | null }) {
  const stages = useStages()
  return (
    <div className="sc-answers">
      {answers.map((a) => (
        <AnswerBubble key={a.stage} a={a} stage={stages.find((s) => s.id === a.stage)} answerable={answerable} />
      ))}
    </div>
  )
}
