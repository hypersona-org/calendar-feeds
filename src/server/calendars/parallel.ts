/** Does something with each item, a few at a time, and gives the answers in the order of the items. */
export async function parallel<I, O>(items: readonly I[], work: (item: I) => Promise<O>, most = 6): Promise<O[]> {
  const answers = Array<O>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(most, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      answers[index] = await work(items[index]!)
    }
  }))
  return answers
}
