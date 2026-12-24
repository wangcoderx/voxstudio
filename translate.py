"""Local-only NLLB translation. Imports and model loading are deferred until first use."""
import importlib.util
import json
import re
import threading
from functools import lru_cache

TARGETS = dict(p.split('=') for p in """
zho_Hans=中文 vie_Latn=越南语 tha_Thai=泰语 eng_Latn=英语 jpn_Jpan=日语 kor_Hang=韩语
ind_Latn=印尼语 zsm_Latn=马来语 tgl_Latn=菲律宾语 mya_Mymr=缅甸语 lao_Laoo=老挝语 khm_Khmr=高棉语
fra_Latn=法语 deu_Latn=德语 spa_Latn=西班牙语 por_Latn=葡萄牙语 ita_Latn=意大利语 rus_Cyrl=俄语
arb_Arab=阿拉伯语 hin_Deva=印地语 nld_Latn=荷兰语 swe_Latn=瑞典语 dan_Latn=丹麦语 fin_Latn=芬兰语
nob_Latn=挪威语 pol_Latn=波兰语 ell_Grek=希腊语 heb_Hebr=希伯来语 tur_Latn=土耳其语 swh_Latn=斯瓦希里语
""".split())
ISO = dict(p.split(':') for p in """
af:afr am:amh ar:arb as:asm az:azj be:bel bg:bul bn:ben bs:bos ca:cat cs:ces cy:cym da:dan de:deu
el:ell en:eng eo:epo es:spa et:est eu:eus fa:pes fi:fin fr:fra ga:gle gd:gla gl:glg gu:guj ha:hau
he:heb hi:hin hr:hrv ht:hat hu:hun hy:hye id:ind ig:ibo is:isl it:ita ja:jpn jv:jav ka:kat kk:kaz
km:khm kn:kan ko:kor ku:kmr ky:kir lg:lug ln:lin lo:lao lt:lit lv:lvs mg:plt mk:mkd ml:mal mn:khk
mr:mar ms:zsm my:mya ne:npi nl:nld no:nob om:gaz or:ory pa:pan pl:pol ps:pbt pt:por qu:quy ro:ron
ru:rus sa:san si:sin sk:slk sl:slv so:som sq:als sr:srp sv:swe sw:swh ta:tam te:tel th:tha tl:tgl
tr:tur ug:uig uk:ukr ur:urd uz:uzn vi:vie xh:xho yo:yor zh:zho zu:zul dz:dzo rw:kin sn:sna st:sot
fo:fao lb:ltz ba:bak mt:mlt nn:nno oc:oci tg:tgk tk:tuk tt:tat
""".split())
guard = threading.Lock()


REQUIRED_FILES = ('model.bin', 'sentencepiece.bpe.model', 'shared_vocabulary.json')
REQUIRED_MODULES = ('ctranslate2', 'sentencepiece', 'py3langid')


@lru_cache(maxsize=4)
def status(path, modules=True):
    # Cheap enough to call from /api/state; never imports the heavy engines.
    missing = []
    if not all((path / name).is_file() for name in REQUIRED_FILES):
        missing.append('model')
    if modules and any(importlib.util.find_spec(name) is None for name in REQUIRED_MODULES):
        missing.append('python')
    return dict(ready=not missing, missing=missing)


@lru_cache(maxsize=1)
def vocabulary(path):
    tokens = json.loads((path / 'shared_vocabulary.json').read_text())
    return [t for t in tokens if re.fullmatch(r'[a-z]{3}_[A-Z][a-z]{3}', t)]


def languages(path):
    try:
        return dict(targets=TARGETS, sources=vocabulary(path))
    except (OSError, ValueError):
        return dict(targets=TARGETS, sources=list(TARGETS))


def validate(path, data):
    original = data['original'].strip()
    source, target = data['source'], data['target']
    if not 1 <= len(original) <= 2000 or '\0' in original:
        raise ValueError('请输入 1 至 2000 字的原文。')
    if target not in TARGETS or (source != 'auto' and source not in vocabulary(path)):
        raise ValueError('请重新选择语言。')
    detected = data.get('detected')
    return dict(original=original, source=source, target=target,
                detected=detected if detected in vocabulary(path) else None)


def detect(text, codes):
    for pattern, code in [(r'[ぁ-ヿ]', 'jpn_Jpan'), (r'[가-힣]', 'kor_Hang'),
                          (r'[ก-๛]', 'tha_Thai'), (r'[ກ-ໟ]', 'lao_Laoo'),
                          (r'[ក-៹]', 'khm_Khmr'), (r'[က-႟]', 'mya_Mymr'),
                          (r'[一-鿿]', 'zho_Hans'), (r'(?i)^\s*hola\b', 'spa_Latn'),
                          (r'(?i)^\s*(hello|hi|good morning|thank you)\b', 'eng_Latn')]:
        if re.search(pattern, text):
            return code
    import py3langid
    by_iso = {code[:3]: code for code in codes}
    for lang, _ in py3langid.rank(text):
        match = by_iso.get(ISO.get(lang, lang))
        if match and (len(text) >= 20 or match in TARGETS or not text.isascii()):
            return match
    return 'eng_Latn'


@lru_cache(maxsize=1)
def engine(path):
    import ctranslate2
    import sentencepiece
    tokenizer = sentencepiece.SentencePieceProcessor(model_file=str(path / 'sentencepiece.bpe.model'))
    model = ctranslate2.Translator(str(path), device='cpu', compute_type='int8', intra_threads=4)
    return tokenizer, model


def segments(line, tokenizer):
    for sentence in re.split(r'(?<=[。！？!?।។؟])\s*|(?<=\.)\s+', line):
        sentence = sentence.strip()
        while sentence:
            tokens = tokenizer.encode(sentence, out_type=str)
            if len(tokens) <= 280:
                yield tokens
                break
            # Split on a natural boundary, preserving every character in the input.
            limit = max(1, len(sentence) * 245 // len(tokens))
            while len(tokenizer.encode(sentence[:limit])) > 280:
                limit //= 2
            pauses = list(re.finditer(r'[\s，,、；;]', sentence[:limit]))
            cut = pauses[-1].end() if pauses and pauses[-1].end() > limit // 2 else limit
            yield tokenizer.encode(sentence[:cut], out_type=str)
            sentence = sentence[cut:].strip()


def translate(path, data):
    state = status(path)
    if not state['ready']:
        detail = '翻译模型与依赖库' if state['missing'] == ['model', 'python'] else ('翻译模型' if 'model' in state['missing'] else 'Python 依赖')
        raise ValueError(f'本地翻译组件未安装（缺少{detail}），可先按原文朗读，或运行 deploy/07_install_translate.sh 安装。')
    with guard:
        try:
            meta = validate(path, data)
            text, source, target = meta['original'], meta['source'], meta['target']
            if source == 'auto':
                source = detect(text, vocabulary(path))
            if source == target:
                return dict(text=text, detected=source)
            tokenizer, model = engine(path)
            lines = text.split('\n')
            output = [[] for _ in lines]
            work = [(i, [source] + tokens + ['</s>']) for i, line in enumerate(lines)
                    for tokens in segments(line, tokenizer) if tokens]
            if len(work) > 150:
                raise ValueError('句子过多，请分成几次翻译。')
            for start in range(0, len(work), 8):
                batch = work[start:start+8]
                results = model.translate_batch([tokens for _, tokens in batch],
                                                target_prefix=[[target] for _ in batch],
                                                beam_size=4, max_decoding_length=512,
                                                no_repeat_ngram_size=5)
                for (index, _), result in zip(batch, results):
                    tokens = result.hypotheses[0]
                    value = tokenizer.decode(tokens[1:]).strip()
                    if not value or len(tokens) >= 512:
                        raise ValueError('部分句子翻译不完整，请缩短原文后重试。')
                    output[index].append(value)
            space = '' if target in ('zho_Hans', 'jpn_Jpan') else ' '
            translated = '\n'.join(space.join(row) for row in output)
            if not translated.strip():
                raise ValueError('未得到译文，请检查原文。')
            return dict(text=translated, detected=source)
        except (OSError, ImportError, RuntimeError) as exc:
            print('Translation error:', exc, flush=True)
            raise ValueError('本地翻译引擎不可用，请检查外置盘或选择原文朗读。') from exc

