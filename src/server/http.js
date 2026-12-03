/** Send a body as a file download with a UTF-8-safe filename. */
export function sendFile(res, body, filename, contentType) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(body);
}
