/** 3단계부터 붙는 확장 검색어. queries[0] 은 원래 질문이라 뺀다. */
export function ExpandedQueries({ queries }: { queries: string[] }) {
  if (queries.length <= 1) return null
  return (
    <p className="queries">
      <b>확장된 검색어</b> {queries.slice(1).join(' · ')}
    </p>
  )
}
