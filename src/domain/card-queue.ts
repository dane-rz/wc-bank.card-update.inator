export class CardQueue {
  private readonly tails = new Map<string, Promise<void>>();

  run<T>(cardId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(cardId) ?? Promise.resolve();
    const result = previous.then(task);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(cardId, tail);
    void tail.then(() => {
      if (this.tails.get(cardId) === tail) this.tails.delete(cardId);
    });
    return result;
  }

  isBusy(cardId: string): boolean {
    return this.tails.has(cardId);
  }
}
