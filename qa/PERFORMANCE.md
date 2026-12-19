# Incremental edits and recovery performance

The benchmark compares the core branch at `b6c60da` with incremental edit batches. Both runs used the same script on Apple M5 Pro, macOS arm64, Electron 27.3.11. No real notes were opened.

| Note text size | Median before | Median after | p95 before | p95 after |
| --- | ---: | ---: | ---: | ---: |
| 10 KiB | 0.6 ms | 0.7 ms | 1.2 ms | 0.8 ms |
| 100 KiB | 1.8 ms | 0.6 ms | 2.5 ms | 0.9 ms |
| 1 MiB | 6.1 ms | 0.6 ms | 7.6 ms | 0.9 ms |
| 5 MiB | 15.9 ms | 0.6 ms | 16.7 ms | 0.8 ms |
| 10 MiB | 26.3 ms | 0.6 ms | 27.2 ms | 0.8 ms |

At every size, each burst produced **20 completed recovery writes before and one after**. At 10 MiB that was 212,071,410 versus 10,603,580 bytes of installed snapshot data per burst. The estimated compact JSON size of the edit arguments for that burst fell from 212,070,730 to 1,420 bytes. Actual Electron wire encoding and physical disk traffic differ from those byte counts.

## Method

Run `npm run benchmark` from the core checkout with dependencies installed and a desktop session. For the original implementation, use the same qa/benchmark.cjs in a disposable copy of the baseline revision and run `node qa/benchmark.cjs`. The script detects the edit protocol at startup. It runs a hidden Electron window and deletes its disposable profile on exit.

- One 1 KiB warm-up followed by three bursts per size. Each burst appends one ASCII character to the first 4 KiB paragraph every 80 ms for 20 edits. Sizes exclude JSON structure. Each percentile uses 60 samples.
- The timer starts just before the renderer calls the actual preload bridge and ends on acknowledgement. The benchmark connects the IPC handler directly to DocumentSession, with normal recovery writes enabled. It excludes Slate rendering, React updates, application menu handling and time until the recovery file reaches disk. These are edit round trips, not total key-to-screen latency.
- Each run waits for a snapshot containing the final edit and compares its contents with the main-process document. The script observes successful atomic file installations. Each edit is acknowledged before the next begins, so there is no extra gain from queueing overlapping requests.
- The 10 KiB median changed by only 0.1 ms. The larger fixtures show a much bigger reduction. This workload does not predict performance for a single huge paragraph, pastes, structural edits or slower machines.

## Trade-offs

Text edits copy the top-level array of references and update the touched blocks. Dirty tracking compares those blocks to the saved snapshot. Structural edits can reindex the document and use full validation and comparison. Saves, recovery snapshots and exceptional resynchronizations still process the full document.

Recovery waits for 500 ms of inactivity or five seconds from the first pending edit. Window blur and renderer loss also request a flush. A process crash can lose the edits since the last completed snapshot, including any in flight. The deadline starts the write and does not guarantee its completion time.
