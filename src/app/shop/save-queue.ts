export class SaveQueue {
  private version = 0;
  private chain: Promise<void> = Promise.resolve();
  private active = 0;

  get current() { return this.version; }
  get pending() { return this.active; }

  edit() { this.version += 1; }

  run<T>(work: (version: number) => Promise<T>) {
    const version = this.version;
    this.active += 1;
    const result = this.chain.then(() => work(version), () => work(version));
    this.chain = result.then(() => { this.active -= 1; }, () => { this.active -= 1; });
    return { result, version };
  }
}
