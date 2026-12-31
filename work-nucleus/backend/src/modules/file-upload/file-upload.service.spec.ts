import {
  FileUploadService,
  PRIVATE_DOCUMENT_URL_SECONDS,
} from './file-upload.service';

const settings: Record<string, string> = {
  S3_BUCKET: 'main-bucket',
  S3_OFFERS_BUCKET: 'offers-bucket',
  AWS_REGION: 'ap-south-1',
  S3_ACCESS_KEY: 'test',
  S3_SECRET_KEY: 'test',
};
const UUID = '[0-9a-f]{8}-[0-9a-f-]{27}';

function setup(pages: any[] = []) {
  const service = new FileUploadService({ get: (key: string) => settings[key] } as any);
  const sent: { name: string; input: any }[] = [];
  const send = jest.spyOn((service as any).s3, 'send').mockImplementation(async (command: any) => {
    sent.push({ name: command.constructor.name, input: command.input });
    return command.constructor.name === 'ListObjectsV2Command' ? pages.shift() : {};
  });
  return { service, sent, send };
}
const file = (mimetype: string, start: number[] | string, originalname = 'Asha Rao PAN ABCDE1234F.pdf') => {
  const buffer = Buffer.from(start as any);
  return { originalname, mimetype, buffer, size: buffer.length } as any;
};

describe('stored file names', () => {
  it("never contain the person's name or their own file name", async () => {
    const { service, sent } = setup();
    const pdf = file('application/pdf', '%PDF-1.4');
    const resume = await service.uploadResume(pdf, 'cand-1');
    const paper = await service.uploadOnboardingDoc(pdf, 'joining-1');

    expect(resume).toMatch(new RegExp(`^resumes/cand-1/${UUID}\\.pdf$`));
    expect(paper).toMatch(new RegExp(`^joining/joining-1/${UUID}\\.pdf$`));
    expect(await service.uploadResume(pdf, 'cand-1')).not.toBe(resume);
    expect(JSON.stringify(sent.map(({ input }) => ({ ...input, Body: '' })))).not.toMatch(/asha|abcde/i);
  });

  it('get their ending from the checked file type, not from the uploaded name', async () => {
    const { service } = setup();
    const doc = file('application/msword', [0xd0, 0xcf, 0x11, 0xe0], 'cv.html');
    expect(await service.uploadResume(doc, 'cand-1')).toMatch(/\.doc$/);
    const photo = file('image/jpeg', [0xff, 0xd8, 0xff, 0xe0], 'id.svg');
    expect(await service.uploadOnboardingDoc(photo, 'joining-1')).toMatch(/\.jpg$/);
    await expect(
      service.uploadResume(file('application/pdf', '<html>'), 'cand-1'),
    ).rejects.toThrow('do not match');
  });
});

describe('download links', () => {
  const secondsOf = (url: string) => Number(new URL(url).searchParams.get('X-Amz-Expires'));

  it('last 5 minutes for private documents and an hour for resumes', async () => {
    const { service } = setup();
    const paper = await service.getPresignedUrl('joining/a/b.pdf', undefined, PRIVATE_DOCUMENT_URL_SECONDS);
    expect(secondsOf(paper)).toBe(300);
    expect(secondsOf(await service.getPresignedUrl('resumes/a/b.pdf'))).toBe(3600);
  });

  it('still work for files saved under the old names', async () => {
    const { service } = setup();
    const url = await service.getPresignedUrl('resumes/cand-1/1700000000000-Asha_CV.pdf', 'Asha CV.pdf');
    expect(new URL(url).pathname).toBe('/resumes/cand-1/1700000000000-Asha_CV.pdf');
    expect(new URL(url).searchParams.get('response-content-disposition')).toBe(
      'inline; filename="Asha_CV.pdf"',
    );
  });
});

describe('deleting files', () => {
  const folder = 'resumes/profile-000000000001/';

  it('empties the whole folder, page by page, except files still in use', async () => {
    const { service, sent } = setup([
      { Contents: [{ Key: `${folder}a.pdf` }, { Key: `${folder}keep.pdf` }], IsTruncated: true, NextContinuationToken: 'p2' },
      { Contents: [{ Key: `${folder}b.pdf` }] },
    ]);
    await service.removeFolder(folder, [`${folder}keep.pdf`]);

    const lists = sent.filter(({ name }) => name === 'ListObjectsV2Command');
    expect(lists.map(({ input }) => [input.Prefix, input.ContinuationToken])).toEqual([
      [folder, undefined],
      [folder, 'p2'],
    ]);
    const deleted = sent.filter(({ name }) => name === 'DeleteObjectCommand');
    expect(deleted.map(({ input }) => input.Key)).toEqual([`${folder}a.pdf`, `${folder}b.pdf`]);
  });

  it.each([
    '',
    '/',
    'resumes/',
    'resumes//',
    'resumes/short/',
    'resumes/profile-000000000001',
    'offers/org-00000000000000001/',
    'joining/../resumes/profile-000000000001/',
    'other/profile-000000000001/',
  ])('refuses to empty "%s"', async (wide) => {
    const { service, send } = setup();
    await expect(service.removeFolder(wide)).rejects.toThrow('Refusing');
    expect(send).not.toHaveBeenCalled();
  });

  it('looks for offer letters in their own bucket', async () => {
    const { service, sent } = setup();
    await service.removeFile('offers/org/offer/v1.pdf');
    await service.removeFile('resumes/a/b.pdf');
    expect(sent.map(({ input }) => input.Bucket)).toEqual(['offers-bucket', 'main-bucket']);
  });

  it('reports a refusal to jobs that can try again, and only logs it elsewhere', async () => {
    const { service, send } = setup();
    send.mockRejectedValue(new Error('AccessDenied') as never);
    await expect(service.removeFile('resumes/a/b.pdf')).rejects.toThrow('AccessDenied');
    await expect(service.deleteFile('resumes/a/b.pdf')).resolves.toBeUndefined();
  });
});
