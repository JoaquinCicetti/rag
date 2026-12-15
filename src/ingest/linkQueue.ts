export type LinkStatus = "pending" | "running" | "done" | "failed";

export interface LinkJob {
  url: string;
  status: LinkStatus;
  chunks?: number;
  error?: string;
}

export type IngestLink = (url: string) => Promise<number>;

export class LinkQueue {
  private readonly jobs = new Map<string, LinkJob>();
  private readonly ingest: IngestLink;
  private draining: Promise<void> | undefined;

  constructor(ingest: IngestLink) {
    this.ingest = ingest;
  }

  add(urls: Array<string>): Array<LinkJob> {
    for (const url of urls) {
      const known = this.jobs.get(url);
      const isBusy = known?.status === "running" || known?.status === "pending";
      if (!isBusy) this.jobs.set(url, { url, status: "pending" });
    }
    this.draining ??= this.drain();
    return this.list();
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
      if (job.status === "pending") this.jobs.delete(job.url);
    }
  }

  async idle(): Promise<void> {
    await this.draining;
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
    try {
      job.chunks = await this.ingest(job.url);
      job.status = "done";
    } catch (error) {
      job.error = error instanceof Error ? error.message : String(error);
      job.status = "failed";
    }
  }
}
