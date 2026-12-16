export type LinkStatus = "pending" | "running" | "done" | "failed";

export interface LinkJob {
  url: string;
  status: LinkStatus;
  chunks?: number;
  error?: string;
}

export type IngestLink = (url: string) => Promise<number>;

export type LinkWork = () => Promise<number>;

export class LinkQueue {
  private readonly jobs = new Map<string, LinkJob>();
  private readonly work = new Map<string, LinkWork>();
  private readonly ingest: IngestLink;
  private draining: Promise<void> | undefined;

  constructor(ingest: IngestLink) {
    this.ingest = ingest;
  }

  add(urls: Array<string>): Array<LinkJob> {
    for (const url of urls) {
      this.enqueue(url, () => this.ingest(url));
    }
    return this.list();
  }

  addWork(url: string, work: LinkWork): boolean {
    return this.enqueue(url, work);
  }

  list(): Array<LinkJob> {
    return [...this.jobs.values()];
  }

  forgetFinished(): void {
    for (const job of this.list()) {
      const isBusy = job.status === "running" || job.status === "pending";
      if (!isBusy) this.jobs.delete(job.url);
    }
  }

  cancelPending(): void {
    for (const job of this.list()) {
      if (job.status === "pending") this.forget(job.url);
    }
  }

  async idle(): Promise<void> {
    await this.draining;
  }

  private enqueue(url: string, work: LinkWork): boolean {
    const known = this.jobs.get(url);
    const isBusy = known?.status === "running" || known?.status === "pending";
    if (isBusy) return false;
    this.jobs.set(url, { url, status: "pending" });
    this.work.set(url, work);
    this.draining ??= this.drain();
    return true;
  }

  private forget(url: string): void {
    this.jobs.delete(url);
    this.work.delete(url);
  }

  private nextPending(): LinkJob | undefined {
    return this.list().find((job) => job.status === "pending");
  }

  private async drain(): Promise<void> {
    let job = this.nextPending();
    while (job) {
      await this.run(job);
      job = this.nextPending();
    }
    this.draining = undefined;
  }

  private async run(job: LinkJob): Promise<void> {
    job.status = "running";
    const work = this.work.get(job.url);
    this.work.delete(job.url);
    try {
      if (!work) throw new Error(`nothing to ingest for ${job.url}`);
      job.chunks = await work();
      job.status = "done";
    } catch (error) {
      job.error = error instanceof Error ? error.message : String(error);
      job.status = "failed";
    }
  }
}
