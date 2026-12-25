import { useEffect, useRef, useState } from 'react';
import { Grid2x2, Move3D, Pause, Play, Scan } from 'lucide-react';
import { display } from './main';
import { readScene, type ObjectSpec } from './state';
import { ToolButton } from '../ui';
import { useLocale } from '../locale';

export default function Scene({ text }: { text: string }) {
  const { t } = useLocale();
  const canvas = useRef<HTMLDivElement>(null);
  const view = useRef<ReturnType<typeof display> | undefined>(undefined);
  const [running, run] = useState(true);
  const [selected, pick] = useState<ObjectSpec>();
  const [grid, toggle] = useState(true);
  const [issue, setIssue] = useState(false);
  const [unit, setUnit] = useState(0);
  useEffect(() => {
    setIssue(false);
    try {
      const plan = readScene(text);
      const stage = display(canvas.current!, plan, pick, () => run(false));
      setUnit(stage.unit);
      view.current = stage;
      return () => {
        stage.dispose();
        view.current = undefined;
      };
    } catch {
      setIssue(true);
    }
  }, [text]);
  useEffect(() => {
    if (view.current) view.current.controls.autoRotate = running;
  }, [running]);
  useEffect(() => {
    if (view.current) view.current.grid.visible = grid;
  }, [grid]);
  return (
    <div className="scene">
      <div ref={canvas} className="scene-stage" />
      {issue ? (
        <div className="error">
          {t(
            'Kiểm tra dữ liệu 3D và WebGL.',
            'Check scene data and WebGL support.',
            '3D データと WebGL を確認してください。',
          )}
        </div>
      ) : (
        <>
          <div className="scene-actions actions">
            <ToolButton
              label={running ? t('Tạm dừng', 'Pause', '一時停止') : t('Xoay', 'Rotate', '回転')}
              onClick={() => run(!running)}
            >
              {running ? <Pause /> : <Play />}
            </ToolButton>
            <ToolButton
              label={t('Nhìn từ trên', 'Top view', '平面図')}
              onClick={() => {
                run(false);
                view.current?.fit(true);
              }}
            >
              <Move3D />
            </ToolButton>
            <ToolButton
              aria-pressed={grid}
              label={t('Lưới', 'Grid', 'グリッド')}
              onClick={() => toggle(!grid)}
            >
              <Grid2x2 />
            </ToolButton>
            <ToolButton
              label={t('Vừa khung', 'Fit to view', '全体表示')}
              onClick={() => view.current?.fit()}
            >
              <Scan />
            </ToolButton>
          </div>
          <div className="scene-info">
            {selected
              ? selected.name + ' · ' + selected.size.join(' × ') + ' m'
              : t(
                  'Kéo để xoay · Chọn vật thể để xem kích thước',
                  'Drag to orbit · Select to measure',
                  'ドラッグで回転 · 選択して寸法を表示',
                )}
            {grid && ' · ' + Number(unit.toPrecision(3)) + ' m'}
          </div>
        </>
      )}
    </div>
  );
}
