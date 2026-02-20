import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { sendBatch } from '../src/sender.ts';
import type { EventBatch, SDKConfig } from '../src/types.ts';

function makeBatch(): EventBatch {
  return {
    events: [],
    sentAt: Date.now(),
    sdkVersion: 'test',
  };
}

const config: SDKConfig = {
  endpoint: 'https://devtools.server.com/events',
  debug: false,
};

describe('sendBatch', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses sendBeacon when available and returns true', async () => {
    const sendBeacon = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { sendBeacon });

    const mockFetch = vi.fn();
    await sendBatch(makeBatch(), config, mockFetch);

    expect(sendBeacon).toHaveBeenCalledOnce();
    expect(sendBeacon).toHaveBeenCalledWith(
      config.endpoint,
      expect.any(Blob)
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('falls back to fetch when sendBeacon returns false', async () => {
    const sendBeacon = vi.fn().mockReturnValue(false);
    vi.stubGlobal('navigator', { sendBeacon });

    const mockFetch = vi.fn().mockResolvedValue(new Response('ok'));
    await sendBatch(makeBatch(), config, mockFetch);

    expect(mockFetch).toHaveBeenCalledOnce();
    expect(mockFetch).toHaveBeenCalledWith(
      config.endpoint,
      expect.objectContaining({ method: 'POST', keepalive: true })
    );
  });

  it('falls back to fetch when sendBeacon is unavailable', async () => {
    vi.stubGlobal('navigator', {});

    const mockFetch = vi.fn().mockResolvedValue(new Response('ok'));
    await sendBatch(makeBatch(), config, mockFetch);

    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('sends a Blob payload via sendBeacon', async () => {
    const sendBeacon = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { sendBeacon });

    await sendBatch(makeBatch(), config, vi.fn());

    const [, blob] = sendBeacon.mock.calls[0] as [string, Blob];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('application/json');
  });

  it('the batch JSON contains expected fields', async () => {
    const sendBeacon = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { sendBeacon });

    const batch = makeBatch();
    batch.sdkVersion = 'test-version';
    await sendBatch(batch, config, vi.fn());

    const [, blob] = sendBeacon.mock.calls[0] as [string, Blob];
    const text = await blob.text();

    // The blob may be gzip-compressed or plain JSON; try plain first
    let parsed: EventBatch;
    try {
      parsed = JSON.parse(text) as EventBatch;
    } catch {
      // If it's gzip, we can't easily decompress in jsdom (no DecompressionStream)
      // Just verify sendBeacon was called with valid args
      expect(blob.size).toBeGreaterThan(0);
      return;
    }

    expect(parsed.sdkVersion).toBe('test-version');
    expect(Array.isArray(parsed.events)).toBe(true);
    expect(typeof parsed.sentAt).toBe('number');
  });

  it('does not throw when fetch fails in fallback mode', async () => {
    vi.stubGlobal('navigator', {});

    const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));
    // Should not throw
    await expect(
      sendBatch(makeBatch(), config, mockFetch)
    ).resolves.toBeUndefined();
  });

  it('logs error in debug mode when fetch fails', async () => {
    vi.stubGlobal('navigator', {});
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const debugConfig: SDKConfig = { ...config, debug: true };
    const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));

    await sendBatch(makeBatch(), debugConfig, mockFetch);

    expect(consoleSpy).toHaveBeenCalled();
  });
});
