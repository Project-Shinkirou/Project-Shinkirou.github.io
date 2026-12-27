export const story = {
  'zh-cn': {
    paths: [
      ['随时随地，重温感动','想在通勤的路上读完那条路线？先查查其他玩家用哪台设备、哪个版本玩过。','查找作品'],
      ['旧日经典，焕发新生','让老作品的线条在新屏幕上更清晰，也让曾经读不懂的对白有了译文。','看画面与翻译'],
      ['与 AI 一起，延续热爱','从你玩过的一条路线、一份珍藏的汉化补丁开始，帮下一位玩家走进这个故事。','参与共建'],
    ],
    heading:'你想为哪个故事做点什么？',
    guide:'在支持 Skills 的 AI 工具中打开 ShinkiEMU 仓库，选一件想做的事，把下面的话交给你的 Agent。也可以直接使用提交表单。',
    subject:'我喜欢的这部视觉小说（填入作品名）',
    tasks:[
      ['分享我的游玩记录','请用 shinkiemu-community 帮我整理兼容性报告。问清发行版、设备、系统、Manager 和核心版本、游玩进度及遇到的问题。区分亲历和推测，未验证的部分留空。'],
      ['让老汉化在新设备上延续','请用 shinkiemu-patch 帮我核对这份社区补丁的原作者、授权和适用版本。在副本上检查原版指纹及版本不符时的处理，再起草 Luau 配方。保留署名，列出已测设备和待验证项。'],
      ['为更多作品接入新引擎','请先确认引擎和现有支持，查找可复用的开源实现及许可。用 CoreKit SDK 规划最小原型，说明怎样验证载入、首帧和输入，并分别列出各平台还需完成的工作。'],
    ],
    review:'先给我看草稿，去掉私人路径、日志原文、游戏资源和存档。等我确认后再公开提交。',
    copy:'复制给 Agent', copied:'已复制', manual:'请选中文字手动复制', docs:'阅读指南', action:'和 AI 一起贡献', label:'从一个故事开始',
  },
  en: {
    paths:[
      ['Return to a story anywhere','Want to finish a route on the train? Check which editions and devices other players have tried.','Find a game'],
      ['See a classic anew','Bring out fine lines on a high-resolution screen and follow dialogue in another language with live translation.','Explore visuals and translation'],
      ['Keep stories alive with AI','A route you finished or a fan translation you saved could help another reader discover a story.','Get involved'],
    ],
    heading:'Which story would you like to help?',
    guide:'Open the ShinkiEMU repository in an AI tool that supports Skills. Pick a task and give the prompt to your agent, or use the submission forms directly.',
    subject:'My visual novel (enter the title)',
    tasks:[
      ['Share my playthrough','Use shinkiemu-community to draft a compatibility report. Ask about the edition, device, OS, Manager and core versions, progress and problems. Separate observations from guesses and leave unverified fields blank.'],
      ['Bring a fan patch to new devices','Use shinkiemu-patch to check authorship, permissions and edition. On a copy, verify original file fingerprints and rejection of mismatched editions. Draft a Luau recipe with credits, tested devices and outstanding checks.'],
      ['Add support for an engine','Identify the engine and existing support. Look for reusable open-source projects and check their licenses. Plan a small CoreKit SDK prototype covering loading, first frame and input, with remaining work per platform.'],
    ],
    review:'Show me a draft without private paths, raw logs, game assets or saves. Wait for my approval before posting.',
    copy:'Copy prompt', copied:'Copied', manual:'Select the text and copy it manually', docs:'Read the guide', action:'Contribute with AI', label:'Start with a story',
  },
  ja: {
    paths:[
      ['いつでも、あの物語へ','通勤の電車で、あのルートの続きを。ほかのプレイヤーが試した端末や発売版を調べてみましょう。','作品を探す'],
      ['懐かしい名作を、新鮮な気持ちで','高解像度の画面でも繊細な線をくっきりと。リアルタイム翻訳で、読めなかった台詞も楽しめます。','画質と翻訳を見る'],
      ['AI と一緒に、物語をつなぐ','読み終えたルートの記録や、大切にしてきた翻訳パッチが、次の誰かと作品を結びます。','参加する'],
    ],
    heading:'好きな物語のために、何をしてみたいですか？',
    guide:'Skills 対応の AI ツールで ShinkiEMU リポジトリを開き、やりたいことを選んで、下の文章をエージェントに渡してください。投稿フォームも直接使えます。',
    subject:'好きな作品（タイトルを入力）',
    tasks:[
      ['プレイした結果を伝える','shinkiemu-community で動作報告の下書きを作ってください。発売版、端末、OS、Manager とコアのバージョン、進行状況、不具合を私に確認し、実際の結果と推測を分けて、未確認の欄は空けてください。'],
      ['昔の翻訳パッチを新しい端末へ','shinkiemu-patch で原作者、許諾、対象の版を確認してください。コピー上で原版のファイル照合と別の版を拒否する動作を検証し、作者名、確認済みの端末、未検証の項目を添えて Luau レシピを下書きしてください。'],
      ['新しいエンジンに対応する','エンジンと既存の対応状況を調べ、再利用できるオープンソース実装とライセンスを確認してください。CoreKit SDK で読み込み、最初の画面、入力を検証する試作計画と各環境の残作業をまとめてください。'],
    ],
    review:'個人のパス、生ログ、ゲーム素材、セーブデータを除いた下書きを見せてください。私が了承するまで公開しないでください。',
    copy:'依頼文をコピー', copied:'コピーしました', manual:'文章を選択してコピーしてください', docs:'ガイドを読む', action:'AI と一緒に参加する', label:'ひとつの物語から',
  },
} as const;


export function contributionPrompt(locale: keyof typeof story, task: number, subject?: string) {
  const copy = story[locale];
  return [subject || copy.subject, copy.tasks[task][1], copy.review].join('\n');
}
