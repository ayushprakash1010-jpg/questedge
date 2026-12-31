import { FileCleanupService } from './file-cleanup.service';

const work = { keys: ['resumes/a/1.pdf'], folders: ['resumes/a/', 'joining/b/'], keep: ['resumes/a/2.pdf'] };

async function setup() {
  let worker: (jobs: { data: any }[]) => Promise<void> = async () => undefined;
  const files = {
    removeFile: jest.fn(async (_key: string) => undefined),
    removeFolder: jest.fn(async (_folder: string, _keep: string[]) => undefined),
  };
  const queue = {
    ensureQueue: jest.fn(async () => undefined),
    registerWorker: jest.fn(async (_name: string, run: any) => void (worker = run)),
    enqueue: jest.fn(async (_name: string, _data: any, _options: any): Promise<any> => 'job-1'),
  };
  const service = new FileCleanupService(files as any, queue as any);
  await service.onModuleInit();
  return { service, files, queue, run: (data: any) => worker([{ data }]) };
}

describe('FileCleanupService', () => {
  it('saves the deletions as jobs that try again, and the jobs delete the files', async () => {
    const { service, files, queue, run } = await setup();
    await service.deleteFiles(work);

    expect(files.removeFile).not.toHaveBeenCalled();
    const jobs = queue.enqueue.mock.calls;
    expect(jobs.map(([, data]) => data)).toEqual([
      { keys: work.keys },
      { folder: 'resumes/a/', keep: work.keep },
      { folder: 'joining/b/', keep: work.keep },
    ]);
    expect(jobs[0][2]).toMatchObject({ retryLimit: 20, retryBackoff: true });

    for (const [, data] of jobs) await run(data);
    expect(files.removeFile.mock.calls).toEqual([['resumes/a/1.pdf']]);
    expect(files.removeFolder.mock.calls).toEqual([
      ['resumes/a/', work.keep],
      ['joining/b/', work.keep],
    ]);
  });

  it('fails the job when storage refuses, so it runs again', async () => {
    const { files, run } = await setup();
    files.removeFile.mockRejectedValue(new Error('AccessDenied'));
    await expect(run({ keys: work.keys })).rejects.toThrow('AccessDenied');
  });

  it('deletes right away when the job cannot be saved, and never fails the caller', async () => {
    const { service, files, queue } = await setup();
    queue.enqueue.mockRejectedValue(new Error('queue is down'));
    files.removeFile.mockRejectedValue(new Error('AccessDenied'));
    await service.deleteFiles(work);
    expect(files.removeFolder).toHaveBeenCalledTimes(2);
  });

  it('has nothing to do for an empty list', async () => {
    const { service, queue } = await setup();
    await service.deleteFiles({ keys: [], folders: [], keep: [] });
    expect(queue.enqueue).not.toHaveBeenCalled();
  });
});
