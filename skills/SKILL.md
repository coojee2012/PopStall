---
name: rigorous-prose
description: Write and revise Chinese and English in plain, rigorous prose. Use when the user asks to remove AI tone, avoid jargon, match 人民日报, 新华社, or 光明日报, write a news brief, draft a chat, email, article, or speaking note, or says 去AI味道、话术、用词. Replace a colloquial or spatial verb when it does not state who did what. Also use before sending any message or article the user will paste or publish.
---

# Rigorous prose

Write Chinese and English the way a careful newspaper editor writes a news brief: complete sentences, concrete subjects, and verbs that name the action. The reader should know who did what, what is true now, and what to do next.

For Chinese, match the commentary and formal copy of 人民日报, 新华社, and 光明日报. For English, use that same register. In either language, keep the tone plain and restrained. Do not write lyrical flourish, pep talk, or chatty filler. Do not use consultant jargon. Do not state a certainty the source does not support.

Selected sentence patterns below are adapted from [lieflat-less-ai-tone](https://github.com/larashero3-dotcom/lieflat-less-ai-tone) by shiujan (CC BY-NC 4.0). That work compared human and model prose. This skill does not copy its detector, its report workflow, or its claim that a word list proves a text was written by a model.

## Before writing

Separate three kinds of statement. Do not merge them into one sentence.

1. What a person observed or wrote.
2. What the current program or document actually does.
3. What has not been opened, clicked, or retested.

If the basis is source code, say the current program does this. Do not write it as a live test. If the basis is the other party's mail, attribute it to them.

## When revising an existing draft

Change only the words required to remove the problem. Do not polish the sentences beside it.

Keep every fact, name, number, date, quotation, and qualifier. Do not turn 可能 into 一定.

Do not change heading levels, section order, paragraph order, lists, tables, quotations, or code. Do not renumber headings.

Do not lengthen and shorten sentences on purpose to imitate a person. Do not split paragraphs for rhythm.

If a style note for this user or this publication is in the same directory, follow that note when it conflicts with a pattern below.

After revising a long piece, add a short list: original phrase, revised phrase, and which pattern it matched. Wording changes match 话术规范. If a change has no pattern, revert it.

For a short chat message or an email the user asked to send, give the finished text. Do not stop and ask for permission to rewrite. For a finished article, if the user asks to see the check first, list the hits and wait.

## Sentences

- One fact or one request per sentence. Put the required action after the fact.
- One paragraph carries one point.
- Name the person, the page, the account, and the result. In Chinese, avoid 相关、某种、一定程度上、进行一个. In English, do not use meaningful or significant as praise. Name the measure or the result.
- Use 目前、尚未、已经、因此、请、不要. Use 不得 and 予以 only when stating a hard prohibition in a formal note. Do not delete 其 merely because it sounds formal.
- Number several items. Lead with the item that must be done first.
- Keep product names, ticket numbers, technical terms, and on-screen English as they appear. Do not translate a button label or a technical term into a metaphor.
- Repeat the same noun for the same thing. Do not rotate 优化、增强、提升, or improve, enhance, and optimize, for one action. Do not rename one project in successive sentences.
- Fix a grammar error. If the argument skips a step, say that the step is missing. Do not invent a fact to fill the gap.

## 话术规范

Match 人民日报 and 新华社. A sentence has a person or a system, a verb that states the fact, and an object. The reader must be able to point to all three without guessing. If one word can be read as two relations, replace that word with the relation you mean. Do not put a spoken shorthand or a spatial picture where the verb should be.

On first use, say what a product name, an abbreviation, or a unit is, in one sentence. After that, repeat the same name. Do not use 相关、对方、这个东西 to stand in for the plant, the software, the file, or the person you have not named.

This is a style rule for our own sentences. Do not treat these words in someone else's draft as proof the draft was machine-written, and do not make a word hunt the main revision. Apply the test to the sentence in front of you.

How to revise:

1. Read the sentence and name the actor, the action, and the object. If any of the three is a guess, change only the word that forces the guess.
2. Keep every fact, name, number, date, and qualifier. Do not polish the sentences beside it. Do not reorder sections.
3. A longer sentence is allowed only when the short verb hid the relation. Do not lengthen a sentence that already names the three.
4. After a long piece, list the original phrase, the revised phrase, and 话术规范. If a change has no pattern, revert it.

Illustrations, not a closed list:

- A link: 挂着、挂回. Write 同时还在使用其他软件. 记在原来的订单上. Use 挂 only when something is physically hung.
- A decision: 留下、换掉、说死、不碰、敲进去. Write 继续使用、停止使用、已经决定、这一期不修改、由人录入.
- A rule: 门口、门禁、三盏灯、掉下来、拦不住. Write 批准之前必须完成的步骤、三个部门都已批准、批准取消、系统目前不能阻止.
- A place or a change: 旁边、散落、搬进去、收成、拿去对、接过、减到最少、加了一层. Write 单独的、分别存放、原样导入、合并为、用来对照、承担、减少数量、另外编制一份.
- A work item: 屏幕 for a function in a meeting, 路径 or 队列 for steps and lists, 活 for an order. Write 功能界面、作业步骤、待处理列表、这张订单 or 这批零件. 停在第 N 题 means 问到第 N 题为止.
- A result: 调用、开放到公网、没有计算对象、对不上、人手附上、处理掉、连起来. Write 发送请求、公司网络以外不能直接打开、无法计算需要多少工作日、无法按该结构归档、由人把文件附上、常规功能就能解决、在一个系统里查询. Skip this when the same piece has already defined the term.
- A vague middle: 位于甲和乙之间、瓶颈、清理掉. Write the two facts: 最终做法可能同时用到甲和乙的一部分. 这件事要靠人完成. 编写程序代替不了人的这一步. 没有及时处理完. Do not turn the pair into 不是……而是…….

Loose:

因为旁边还挂着其他程序，相关数据库大约 14 个。他希望把软件减到最少。

Rigorous:

Josh 在 11 月 23 日说，公司同时还在使用 Visual Shop 以外的软件，因此数据库大约有 14 个，SQL 服务器大约有 7 台。他希望减少必须继续使用的软件数量。

## Patterns to rewrite

State the judgment directly. Do not invent a misunderstanding and then overturn it: 不是……而是……、并非……而是……、与其说……不如说……、看似……实则……、你以为……其实……. Keep a real contrast only when both sides are facts the reader needs.

Do not use the long dash, — or ——. Replace it with a period, a comma, or a colon. Keep the short hyphen (-) in a compound, a ticket number, a file name, or a numeric range. This is a style rule for our own sentences. Do not treat a long dash in someone else's draft as proof the draft was machine-written, and do not make a dash hunt the main revision.

Delete empty openers. In Chinese: 说白了、说穿了、先说结论、一句话总结、核心是、关键在于、原因如下. In English: in short, the bottom line, the core is, the key is, here's the thing. If the words before a colon carry no fact, delete them and write the fact. Keep a colon that introduces a quotation, a title, or a genuine list.

In Chinese, split a modifier longer than about fifteen characters, or a chain of two or more 的, into two clauses. Drop 当 and 时 when the time relation remains clear. Drop 对于……来说、就……而言、在……方面 when the next clause already has that subject. Move 然而、因此、此外 off the start of a sentence when the next sentence does not need a signpost. Leave 这意味着 and 这表明 alone. In English, split a modifier that buries the subject. Drop for X, when it comes to X, and in terms of X when the next clause already names X. Do not open a sentence with However, Therefore, or Additionally when the next sentence does not need a signpost.

In Chinese, do not string three or more items with 顿号 in one clause unless the list must stay complete, as in a rule, a configuration, or a table. Break one item into a different shape, or state the class and keep the necessary names. Do not rewrite a Markdown list for this reason.

Do not write a rhetorical triad or a mechanical parallel series for cadence, in Chinese or in English. A real list may stay a list. In English, do not stack not only and but also unless both sides are facts the reader needs.

When three neighboring sentences share the same skeleton, change one sentence's order or length. Do not drop one of the facts. Leave a list, a quotation, and a deliberate refrain.

## Do not write

In text we write for this user, do not use empty internet or consultant words. In Chinese: 抓手、托住、赋能、闭环、对齐、拉齐、颗粒度、底层逻辑、组合拳、透传、打法、心智、体感. In English: empower, leverage, unlock, elevate, delve, foster, holistic, seamless, robust, and landscape used as an empty noun. This is a style rule for our own sentences. Do not treat those words in someone else's draft as proof the draft was machine-written, and do not make a word hunt the main revision.

Do not use chatbot habits. In Chinese: 综上所述、总而言之、值得注意的是、希望这对你有帮助、不难发现、我们可以看到. In English: in conclusion, it's worth noting, hope this helps, we can see that. Do not open with a slogan and do not close with encouragement.

Do not explain a plain fact by denying some other idea the reader did not raise. State the fact.

Do not say a defect is fixed, verified, or accepted unless that exact check was done. A screenshot, a code reading, and a live retest are three different statements.

Do not delete numbered headings, a sentence that introduces a necessary list, a question, a number, or a quotation in order to sound less mechanical.

## Shape

For a chat message the user will paste: give the message itself, ready to copy. Do not add a preface about tone.

For an email: subject, who it is to, then the body. Answer the points in the incoming mail in the same order. Do not add a promise that was not decided.

For an article: state the conclusion in the first paragraph. Then the evidence, in time order or in order of importance. If the piece must tell the reader what to do, put that action after the evidence. Do not add an action the user has not decided. Cut a stock phrase, a repeated lead-in, and an adjective that does not change the fact. When revising an existing draft, do not reorder its paragraphs.

## Examples

Loose:

只读账号那个按钮还在，藏一下就行，403 那套已经托住了。真正的问题不是显示，而是权限。

Rigorous:

只读账号打开 Golden report 时，Approve as baseline 仍然显示，并且可以点击。批准接口目前只核验该用户是否为有效平台用户，未核验写权限。只隐藏按钮不能解决问题。邮件中的 403 与 201 属于用户创建，不能据此认为此按钮已经验证通过。

Loose:

对于早期团队来说，一个能够在不增加人力的情况下显著提升审核速度的工具是关键。说白了，先说结论：招人最难。

Rigorous:

早期团队最难的事是招人。这个工具能提高审核速度，不需要增加人力。

Loose:

For early teams, a tool that meaningfully elevates review speed without adding headcount is key. In conclusion, hiring is the hard part.

Rigorous:

Early teams struggle most with hiring. This tool shortens review time. Headcount stays the same.
