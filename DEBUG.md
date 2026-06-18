# デバッグガイド

## 問題：「Gmailに接続」ボタンをクリックしても反応がない

### 調査手順：

1. **バックグラウンドサービスのログを確認する**
   - Chromeの拡張機能管理ページ (chrome://extensions/) を開く
   - 対象の拡張機能を見つける
   - 「ビューを検証」→「service worker」をクリックする
   - 開いたコンソールでログを確認する

2. **ポップアップウィンドウのログを確認する**
   - 拡張機能アイコンを右クリックする
   - 「ポップアップを検証」を選択する
   - コンソールのログを確認する

3. **よくあるエラーと解決方法**

### エラー1: OAuth2 not granted or revoked
**原因**: 拡張機能IDがGoogle Cloud Consoleで設定したものと一致していない
**解決方法**:
1. 拡張機能管理ページに表示されている拡張機能IDをコピーする
2. [Google Cloud Console](https://console.cloud.google.com/) にアクセスする
3. 対象のOAuth 2.0クライアントIDを見つける
4. クライアントを編集し、「承認済みのJavaScript生成元」を更新する：
   - 追加: `chrome-extension://あなたの拡張機能ID`

### エラー2: Invalid client_id
**原因**: manifest.json内のclient_idが正しくない
**解決方法**:
1. client_idの形式が正しいことを確認する（.apps.googleusercontent.com で終わっているはず）
2. このclient_idの種類が「Webアプリケーション」ではなく「Chromeアプリ」であることを確認する

### エラー3: Permission denied
**原因**: Gmail APIが有効化されていない
**解決方法**:
1. Google Cloud Consoleにアクセスする
2. 「APIとサービス」→「ライブラリ」でGmail APIを検索する
3. Gmail APIが有効化されていることを確認する

### エラー4: Redirect URI mismatch
**原因**: OAuthの設定に問題がある
**解決方法**:
1. Google Cloud Consoleで
2. OAuth 2.0クライアントを編集する
3. アプリケーションの種類が「Chrome拡張機能」であることを確認する
4. 拡張機能IDが正しいことを確認する

## OAuthセットアップの完全な手順

1. **新しいOAuthクライアントを作成する**（現在のものが動作しない場合）
   ```
   1. https://console.cloud.google.com/ にアクセスする
   2. プロジェクトを選択するか、新しいプロジェクトを作成する
   3. Gmail APIを有効化する
   4. 認証情報を作成 → OAuthクライアントID
   5. アプリケーションの種類：Chrome拡張機能
   6. 拡張機能IDを入力する（chrome://extensions/ から取得）
   7. 生成されたクライアントIDをコピーする
   ```

2. **manifest.jsonを更新する**
   ```json
   "oauth2": {
     "client_id": "新しいクライアントID.apps.googleusercontent.com",
     "scopes": ["https://www.googleapis.com/auth/gmail.readonly"]
   }
   ```

3. **拡張機能を再読み込みする**
   - chrome://extensions/ ページで
   - 拡張機能の更新ボタンをクリックする

4. **認可をテストする**
   - 拡張機能アイコンをクリックする
   - 「Gmailに接続」をクリックする
   - Googleの認可ウィンドウがポップアップ表示されるはず

## 詳細なエラー情報を確認する

バックグラウンドサービスのコンソールでは、以下のようなログが確認できるはずです：
- "Received checkAuth request" - ボタンのクリックが受信されたことを示す
- "Getting auth token..." - 認可の取得を開始した
- "Auth error: ..." - 具体的なエラー情報
- "Auth token obtained successfully" - 認可成功

何のログも表示されない場合、以下の可能性があります：
1. 拡張機能が正しく読み込まれていない
2. background.jsに構文エラーがある
3. manifest.jsonの設定に問題がある

## クイックテスト

service workerのコンソールで以下を実行する：
```javascript
chrome.identity.getAuthToken({ interactive: true }, (token) => {
  console.log('Token:', token);
  console.log('Error:', chrome.runtime.lastError);
});
```

これによりOAuthの認可フローを直接テストできます。
