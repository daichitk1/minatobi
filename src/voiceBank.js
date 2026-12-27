// 単体 HTML と Node では音声を同梱する。静的サイト版はビルド時に便別に分割。
import guide from './assets/guide.json' with { type: 'json' };
import cities from './assets/cities.json' with { type: 'json' };
import streets from './assets/streets.json' with { type: 'json' };

export default {...guide,...cities,...streets};
