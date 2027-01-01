export function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildAppUrl(appPublicUrl: string, path: string): string {
  const base = appPublicUrl.trim().replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const candidate = `${base}${cleanPath}`;
  const parsed = new URL(candidate);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('APP_PUBLIC_URL must use http or https protocol.');
  }
  return parsed.toString();
}

export interface RenderedEmailTemplate {
  subject: string;
  html: string;
  text: string;
}

export function wrapEmailLayout(params: {
  title: string;
  bodyHtml: string;
  footerNote?: string;
}): string {
  const safeTitle = escapeHtml(params.title);
  const safeFooter = escapeHtml(
    params.footerNote ??
      'KLE College Result Analysis System · Automated Security & Institutional Notification'
  );
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background-color:#FBF8F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1F2937;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #ECECEC;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:#FFF7EA;border-bottom:1px solid #F5DFB5;">
        <h1 style="margin:0;font-size:18px;line-height:24px;color:#111827;">${safeTitle}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:14px;line-height:22px;color:#374151;">
        ${params.bodyHtml}
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#FAFAFA;border-top:1px solid #ECECEC;font-size:12px;line-height:18px;color:#6B7280;">
        ${safeFooter}
      </td>
    </tr>
  </table>
</body>
</html>`;
}
