import fs from 'node:fs';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import { Agent, EnvHttpProxyAgent, setGlobalDispatcher } from 'undici';

const PEM_BLOCK_REGEX = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;

function extractPemCerts(raw: string): string[] {
  return raw.match(PEM_BLOCK_REGEX) ?? [];
}

function readSystemRootCertificates(): string[] {
  // 1. Native Node 22.15+ API (fast, cross-platform, reads Windows/macOS/Linux OS trust stores)
  const tlsWithSystemCa = tls as typeof tls & {
    getCACertificates?: (type?: 'default' | 'system' | 'bundled' | 'extra') => string[];
  };

  if (typeof tlsWithSystemCa.getCACertificates === 'function') {
    try {
      const systemCerts = tlsWithSystemCa.getCACertificates('system');
      if (Array.isArray(systemCerts) && systemCerts.length > 0) {
        return systemCerts;
      }
    } catch {
      // Fall through to OS fallback below
    }
  }

  // 2. Fallback for older Node versions on Windows (reads Trusted Root CA store)
  if (process.platform === 'win32') {
    try {
      const psScript = [
        "$stores = @('Cert:\\LocalMachine\\Root', 'Cert:\\CurrentUser\\Root', 'Cert:\\LocalMachine\\CA');",
        'foreach ($s in $stores) {',
        '  if (Test-Path $s) {',
        '    Get-ChildItem $s | ForEach-Object {',
        '      $b64 = [Convert]::ToBase64String($_.RawData, [Base64FormattingOptions]::InsertLineBreaks);',
        '      Write-Output "-----BEGIN CERTIFICATE-----";',
        '      Write-Output $b64;',
        '      Write-Output "-----END CERTIFICATE-----";',
        '    }',
        '  }',
        '}',
      ].join(' ');

      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psScript],
        {
          encoding: 'utf8',
          timeout: 5000,
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
        }
      );
      return extractPemCerts(out);
    } catch {
      return [];
    }
  }

  // 3. Fallback for older Node versions on macOS
  if (process.platform === 'darwin') {
    const certs: string[] = [];
    for (const keychain of [
      '/System/Library/Keychains/SystemRootCertificates.keychain',
      '/Library/Keychains/System.keychain',
    ]) {
      try {
        const out = execFileSync('security', ['find-certificate', '-a', '-p', keychain], {
          encoding: 'utf8',
          timeout: 4000,
          maxBuffer: 16 * 1024 * 1024,
        });
        certs.push(...extractPemCerts(out));
      } catch {
        // ignore missing keychain
      }
    }
    return certs;
  }

  return [];
}

function readExtraCaFile(): string[] {
  const extraPath = (process.env.NODE_EXTRA_CA_CERTS || '').trim();
  if (!extraPath) return [];
  try {
    const content = fs.readFileSync(extraPath, 'utf8');
    return extractPemCerts(content);
  } catch {
    return [];
  }
}

/**
 * Configures Node's global fetch() dispatcher to trust both Node's bundled Mozilla CAs
 * and the operating system's Trusted Root CA store (plus NODE_EXTRA_CA_CERTS and
 * corporate HTTP_PROXY/HTTPS_PROXY if present), while keeping strict TLS verification enabled.
 *
 * Resolves SELF_SIGNED_CERT_IN_CHAIN errors on corporate Windows/macOS networks with
 * SSL-inspecting proxies (Zscaler, Netskope, Palo Alto, etc.) automatically at startup.
 */
export function configureSystemTlsAndProxy(): void {
  const hasProxy = Boolean(
    process.env.HTTPS_PROXY ||
      process.env.https_proxy ||
      process.env.HTTP_PROXY ||
      process.env.http_proxy
  );

  const isDesktopOs = process.platform === 'win32' || process.platform === 'darwin';
  const extraCerts = readExtraCaFile();

  // On Linux containers without proxy or extra certs, keep Node's default dispatcher untouched
  if (!isDesktopOs && !hasProxy && extraCerts.length === 0) {
    return;
  }

  const systemCerts = isDesktopOs ? readSystemRootCertificates() : [];
  const combinedSet = new Set<string>([
    ...tls.rootCertificates,
    ...systemCerts,
    ...extraCerts,
  ]);
  const ca = Array.from(combinedSet);

  const connectOptions = {
    ca,
    rejectUnauthorized: true,
  };

  try {
    if (hasProxy) {
      setGlobalDispatcher(
        new EnvHttpProxyAgent({
          connect: connectOptions,
          requestTls: connectOptions,
          proxyTls: connectOptions,
        })
      );
      console.log(
        `[TLS] Configured global proxy + OS trust store (${ca.length} root CAs loaded).`
      );
    } else if (systemCerts.length > 0 || extraCerts.length > 0) {
      setGlobalDispatcher(
        new Agent({
          connect: connectOptions,
        })
      );
      console.log(
        `[TLS] Loaded OS/system trust store into global fetch (${ca.length} root CAs).`
      );
    }
  } catch (err) {
    console.warn(
      '[TLS] Could not configure custom system CA dispatcher; continuing with default Node TLS:',
      err instanceof Error ? err.message : String(err)
    );
  }
}
