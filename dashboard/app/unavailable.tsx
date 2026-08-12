export function DataUnavailable({ section = "Treasury data" }: { section?: string }) {
  return <>
    <section className="hero">
      <span className="eyebrow">READ ONLY · SAFE STATE</span>
      <h1>データを一時取得できません</h1>
      <p className="subtle">{section} の読み取り接続を再確認しています。資産や秘密鍵には影響ありません。</p>
    </section>
    <section className="grid">
      <article className="card wide">
        <label>Connection status</label>
        <div className="value risk warn">UNAVAILABLE</div>
        <p className="subtle">しばらく待ってから再読み込みしてください。画面は読み取り専用で、送金や署名は実行しません。</p>
      </article>
    </section>
  </>;
}
