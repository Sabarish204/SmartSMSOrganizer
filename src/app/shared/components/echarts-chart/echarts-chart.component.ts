import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  effect,
  input,
  viewChild,
} from '@angular/core';
import type { EChartsCoreOption } from 'echarts/core';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  CanvasRenderer,
]);

@Component({
  selector: 'app-echarts-chart',
  standalone: true,
  template: `<div #container class="chart-box" [style.height.px]="height()"></div>`,
  styles: `
    .chart-box {
      width: 100%;
    }
  `,
})
export class EchartsChartComponent implements AfterViewInit, OnDestroy {
  readonly option = input.required<EChartsCoreOption>();
  readonly height = input(220);

  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private instance: echarts.ECharts | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor() {
    effect(() => {
      const opt = this.option();
      if (this.instance) {
        this.instance.setOption(opt, true);
      }
    });
  }

  ngAfterViewInit(): void {
    const el = this.container().nativeElement;
    if (typeof window === 'undefined' || !el) return;
    try {
      this.instance = echarts.init(el, undefined, { renderer: 'canvas' });
      this.instance.setOption(this.option(), true);

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.instance?.resize());
        this.resizeObserver.observe(el);
      }
    } catch {
      // Gracefully skip canvas initialization in jsdom unit test environment.
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.instance?.dispose();
    this.instance = null;
  }
}
