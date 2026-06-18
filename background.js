let authToken = null;

chrome.runtime.onInstalled.addListener(() => {
  console.log('Gmail Auto-Fill Extension installed');

  // デフォルトの自動ログインサイト設定を初期化
  chrome.storage.local.get(['autoLoginSites'], (result) => {
    if (!result.autoLoginSites || result.autoLoginSites.length === 0) {
      const defaultAutoLoginSites = [
        {
          id: 'makeshop-' + Date.now(),
          name: 'Makeshop',
          enabled: true,
          urlPattern: 'console.makeshop.jp/login,stg-console.makeshop.jp/login',
          username: '',
          password: '',
          twoFactorType: 'email',
          emailSender: 'noreply@makeshop.jp',
          otpSecret: ''
        }
      ];
      chrome.storage.local.set({ autoLoginSites: defaultAutoLoginSites });
      console.log('Default auto-login sites initialized');
    }
  });
});

async function getAuthToken() {
  console.log('Getting auth token...');
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive: true }, (token) => {
      if (chrome.runtime.lastError) {
        console.error('Auth error:', chrome.runtime.lastError);
        reject(chrome.runtime.lastError);
      } else {
        console.log('Auth token obtained successfully');
        authToken = token;
        resolve(token);
      }
    });
  });
}

async function fetchLatestEmails(query = 'is:unread', maxResults = 10, sender = 'noreply@makeshop.jp') {
  try {
    if (!authToken) {
      authToken = await getAuthToken();
    }

    const fullQuery = `from:${sender} ${query}`;
    console.log('Fetching emails with query:', fullQuery);

    const response = await fetch(
      `https://www.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(fullQuery)}&maxResults=${maxResults}`,
      {
        headers: {
          'Authorization': `Bearer ${authToken}`
        }
      }
    );

    if (!response.ok) {
      if (response.status === 401) {
        authToken = null;
        return await fetchLatestEmails(query, maxResults, sender);
      }
      throw new Error(`Gmail API error: ${response.status}`);
    }

    const data = await response.json();
    const messages = data.messages || [];
    console.log(`Found ${messages.length} emails from ${sender}`);
    
    const emailContents = await Promise.all(
      messages.map(async (message) => {
        const msgResponse = await fetch(
          `https://www.googleapis.com/gmail/v1/users/me/messages/${message.id}`,
          {
            headers: {
              'Authorization': `Bearer ${authToken}`
            }
          }
        );
        return msgResponse.json();
      })
    );

    return emailContents;
  } catch (error) {
    console.error('Error fetching emails:', error);
    return [];
  }
}

function extractVerificationCode(emailContent) {
  if (!emailContent.payload) return null;

  const headers = emailContent.payload.headers || [];
  const subject = headers.find(h => h.name === 'Subject')?.value || '';
  const from = headers.find(h => h.name === 'From')?.value || '';

  console.log('Extracting code from subject:', subject);

  // 1) Subject patterns (Makeshop-style + generic)
  const subjectPatterns = [
    /認証コードのご案内[：:]\s*(\d{6})/,
    /認証コード[：:]\s*(\d{6})/,
    /verification code[：:]\s*(\d{4,8})/i,
    /code[：:]\s*(\d{4,8})/i,
    /\b(\d{6})\b/,
    /\b(\d{4,8})\b/
  ];

  for (const pattern of subjectPatterns) {
    const match = subject.match(pattern);
    if (match && match[1]) {
      console.log('Found code in subject:', match[1]);
      return {
        code: match[1],
        timestamp: parseInt(emailContent.internalDate),
        from: from,
        subject: subject
      };
    }
  }

  // 2) Body fallback - find 4-8 digit number
  const bodyData = getEmailBody(emailContent.payload);
  const snippet = emailContent.snippet || '';
  const fullContent = bodyData + ' ' + snippet;

  const bodyMatch = fullContent.match(/\b\d{6}\b/) || fullContent.match(/\b\d{4,8}\b/);
  if (bodyMatch) {
    console.log('Found code in body:', bodyMatch[0]);
    return {
      code: bodyMatch[0],
      timestamp: parseInt(emailContent.internalDate),
      from: from,
      subject: subject
    };
  }

  return null;
}

function getEmailBody(payload) {
  let body = '';
  
  if (payload.body?.data) {
    body = decodeBase64(payload.body.data);
  } else if (payload.parts) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        body += decodeBase64(part.body.data);
      } else if (part.mimeType === 'text/html' && part.body?.data) {
        const htmlContent = decodeBase64(part.body.data);
        body += stripHtml(htmlContent);
      } else if (part.parts) {
        body += getEmailBody(part);
      }
    }
  }
  
  return body;
}

function decodeBase64(data) {
  try {
    const decoded = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
    return decodeURIComponent(escape(decoded));
  } catch (e) {
    return '';
  }
}

function stripHtml(html) {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

async function notifyContentScripts(codeInfo) {
  try {
    // すべてのタブを取得
    const tabs = await chrome.tabs.query({});
    
    for (const tab of tabs) {
      try {
        // 各タブの content script に認証コードを送信
        await chrome.tabs.sendMessage(tab.id, {
          action: 'newVerificationCode',
          code: codeInfo
        });
      } catch (error) {
        // 一部のタブには content script がない場合があるため、エラーを無視
        // console.log('Could not send to tab:', tab.id);
      }
    }
    console.log('Notified content scripts of new verification code:', codeInfo.code);
  } catch (error) {
    console.error('Error notifying content scripts:', error);
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getLatestCode') {
    (async () => {
      try {
        // emailSender can be passed by caller (defaults to makeshop)
        const emailSender = request.emailSender || 'noreply@makeshop.jp';
        const tenMinAgo = Math.floor((Date.now() - 600000) / 1000);
        const emails = await fetchLatestEmails(`after:${tenMinAgo}`, 5, emailSender);
        let latestCode = null;
        let latestTimestamp = 0;

        for (const email of emails) {
          const codeInfo = extractVerificationCode(email);
          if (codeInfo && codeInfo.timestamp > latestTimestamp) {
            latestCode = codeInfo;
            latestTimestamp = codeInfo.timestamp;
          }
        }

        if (latestCode) {
          notifyContentScripts(latestCode);
        }

        sendResponse({ success: true, code: latestCode });
      } catch (error) {
        sendResponse({ success: false, error: error.message });
      }
    })();
    return true;
  }

  if (request.action === 'checkAuth') {
    console.log('Received checkAuth request');
    getAuthToken()
      .then(() => {
        console.log('Authentication successful');
        sendResponse({ authenticated: true });
      })
      .catch((error) => {
        console.error('Authentication failed:', error);
        sendResponse({ authenticated: false, error: error.message || error.toString() });
      });
    return true;
  }

  if (request.action === 'searchEmails') {
    (async () => {
      try {
        const emails = await fetchLatestEmails(request.query || 'is:unread', request.maxResults || 10);
        const codes = [];
        
        for (const email of emails) {
          const codeInfo = extractVerificationCode(email);
          if (codeInfo) {
            codes.push(codeInfo);
          }
        }

        sendResponse({ success: true, codes: codes });
      } catch (error) {
        sendResponse({ success: false, error: error.message });
      }
    })();
    return true;
  }
});