const find = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const player = find('#player');
const video = find('video');
const lightbox = find('#lightbox');
const screenImage = find('#screen img');

for (let i = 0; i < 48; i++) {
  const bar = document.createElement('i');
  bar.style.height = (12 + 84 * Math.abs(Math.sin(i * 1.71) * Math.cos(i * .32))) + '%';
  find('#wave').append(bar);
}

for (const button of all('[data-demo]')) {
  button.onclick = () => {
    player.showModal();
    video.currentTime = 0;
    video.play().catch(() => { /* Native controls remain available. */ });
  };
}
player.onclose = () => video.pause();
for (const dialog of all('dialog')) {
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  };
}

const descriptions = {
  product: '上传原图，点选看得见的商品特点。把有依据的卖点和拍摄限制随商品一起保存。',
  start: '带着选好的原图开始。可以和创作助手对话，也可以直接选择适合商品的玩法。',
  board: find('#caption').textContent,
  delivery: '按账号和送审批次核对成片，指定镜头退回修改，或通过后下载 MP4 和 SRT、VTT 字幕。'
};
function choices(selector, select) {
  const buttons = all(selector);
  buttons.forEach((button, i) => {
    button.onclick = () => {
      buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      select(button, i);
    };
  });
}
choices('[data-view]', button => {
  const view = button.dataset.view;
  screenImage.src = view + '.png';
  screenImage.alt = button.textContent + '界面';
  find('#caption').textContent = descriptions[view];
});
find('#screen').onclick = () => {
  find('#lightbox img').src = screenImage.src;
  find('#lightbox strong').textContent = screenImage.alt;
  lightbox.showModal();
};

const scripts = [
  ['吃完点心，纸巾在哪儿？', '拍一条 15 秒的达人商品体验。小夏坐在办公桌旁吃完点心，手指沾了饼干碎。拍手从盒顶抽出纸巾的动作，最后切回包装正面，引导查看商品规格。'],
  ['沿用参考片的节奏，换成自己的商品', '用一条有权使用的 14 秒广告做参考改编。前 4 秒拍桌面纸盒，接着 5 秒切到盒顶纸巾特写，最后 5 秒拉回客厅全景。只借用节奏，重写画面和台词。'],
  ['还有十秒，视频会议就要开始了', '拍一条剧情带货短片。小夏准备接入会议，发现手上沾着饼干碎。她从电脑右边的纸盒里抽纸擦手，再按下接听键。保持桌面和纸盒位置连贯。'],
  ['“你把我的纸藏哪儿了？”', '拍一条双人趣味广告。小林到处找纸巾，阿宁说：“你手肘旁边那张，正朝你招手呢。”镜头顺着阿宁的视线转到盒顶露出的纸巾，最后拍两人相视一笑。']
];
function showScript(i) {
  const [title, prompt] = scripts[i];
  find('article h3').textContent = title;
  find('article p').textContent = prompt;
  find('article .copy').textContent = '复制创作要求';
}
choices('.choices button', (_, i) => showScript(i));
showScript(0);

for (const button of all('.copy')) {
  const label = button.textContent;
  let reset;
  button.onclick = async () => {
    const source = button.closest('article') ? find('article p') : find('code');
    try {
      await navigator.clipboard.writeText(source.textContent);
      button.textContent = '已复制';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(source);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      button.textContent = '已选中，请手动复制';
    }
    clearTimeout(reset);
    reset = setTimeout(() => { button.textContent = label; }, 2200);
  };
}
