import type { CapturedRequest, QueueEntry } from './types.ts';
import { makeDedupeKey } from './url-parser.ts';

export class EventQueue {
  private readonly entries = new Map<string, QueueEntry>();

  push(data: CapturedRequest): void {
    const dedupeKey = makeDedupeKey(
      data.method,
      data.domain,
      data.path,
      Object.keys(data.queryParams).sort(),
      data.graphqlOperationName
    );

    const existing = this.entries.get(dedupeKey);
    if (existing !== undefined) {
      existing.count++;
    } else {
      this.entries.set(dedupeKey, { data, count: 1, dedupeKey });
    }
  }

  flush(): QueueEntry[] {
    const snapshot = Array.from(this.entries.values());
    this.entries.clear();
    return snapshot;
  }

  size(): number {
    return this.entries.size;
  }
}
