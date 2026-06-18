// 簡易版 TOTP (Time-based One-Time Password) 実装

function base32Decode(base32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  let value = '';

  for (let i = 0; i < base32.length; i++) {
    const val = alphabet.indexOf(base32.charAt(i).toUpperCase());
    if (val === -1) continue;
    bits += val.toString(2).padStart(5, '0');
  }

  const result = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    result.push(parseInt(bits.substr(i, 8), 2));
  }

  return new Uint8Array(result);
}

async function hmacSha1(key, message) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign('HMAC', cryptoKey, message);
  return new Uint8Array(signature);
}

function generateHOTP(secret, counter) {
  return new Promise(async (resolve) => {
    const decodedSecret = base32Decode(secret);

    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    view.setBigUint64(0, BigInt(counter), false);

    const hmac = await hmacSha1(decodedSecret, new Uint8Array(buffer));

    const offset = hmac[hmac.length - 1] & 0x0f;
    const code = (
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)
    ) % 1000000;

    resolve(code.toString().padStart(6, '0'));
  });
}

async function generateTOTP(secret, timeStep = 30) {
  const now = Math.floor(Date.now() / 1000);
  const counter = Math.floor(now / timeStep);
  const secondsRemaining = timeStep - (now % timeStep);

  const otp = await generateHOTP(secret, counter);

  return {
    otp,
    secondsRemaining
  };
}

// 関数をエクスポート
window.generateTOTP = generateTOTP;
