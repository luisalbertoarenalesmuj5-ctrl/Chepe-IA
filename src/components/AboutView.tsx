import React from 'react';
import { Brain, Calculator, Globe, Mic, ShieldCheck, Sparkles } from 'lucide-react';
import { RobotMascot } from './RobotMascot';

interface AboutViewProps {
  festive?: boolean;
}

export const AboutView: React.FC<AboutViewProps> = ({ festive = false }) => {
  const pillars = [
    {
      title: 'Inteligencia y Razonamiento',
      desc: 'Comprende preguntas complejas, mantiene el contexto de cada conversación y ajusta el nivel de análisis según lo que necesites.',
      icon: Brain,
    },
    {
      title: 'Búsqueda Web Verificada',
      desc: 'Consulta información actualizada en la web e incluye enlaces directos a las fuentes consultadas.',
      icon: Globe,
    },
    {
      title: 'Multimedia y Voz Bidireccional',
      desc: 'Analiza imágenes, capturas, PDFs y documentos; transcribe dictado por micrófono y responde con voz natural en tiempo real.',
      icon: Mic,
    },
    {
      title: 'Herramientas Exactas',
      desc: 'Calculadora científica y de unidades impulsada por mathjs, estudio de código HTML/TS/Python con vista previa, correo Gmail y exportación SVG/PNG.',
      icon: Calculator,
    },
    {
      title: 'Memoria Autorizada',
      desc: 'Nunca guarda preferencias sin tu permiso expreso. Puedes pausar, editar o vaciar tus datos guardados en Configuración.',
      icon: ShieldCheck,
    },
    {
      title: 'Personalidad y Ética',
      desc: 'Amable, natural, honesta sobre sus capacidades reales, respetuosa con los derechos de autor y comprometida con la seguridad.',
      icon: Sparkles,
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div
          className={`p-6 rounded-2xl border flex flex-col sm:flex-row items-center gap-6 ${
            festive
              ? 'border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#061D1A]/90'
              : 'border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536]/85'
          }`}
        >
          <RobotMascot size="sm" festive={festive} className="w-24 h-24 shrink-0" />
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Chepe AI
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Proyecto independiente desarrollado por un joven programador de Guatemala para ofrecer
              una plataforma de inteligencia artificial moderna, multimodal y útil para todos. Utiliza
              tecnología de Google Gemini como motor en el servidor, manteniendo la identidad,
              nombre y diseño propios de Chepe AI.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {pillars.map((p) => {
            const Icon = p.icon;
            return (
              <div
                key={p.title}
                className={`p-5 rounded-xl border ${
                  festive
                    ? 'border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#061D1A]/85'
                    : 'border-slate-200 dark:border-blue-400/25 bg-white dark:bg-[#091536]/80'
                }`}
              >
                <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-white">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      festive
                        ? 'text-emerald-600 dark:text-amber-300'
                        : 'text-blue-600 dark:text-sky-400'
                    }`}
                  />
                  <span>{p.title}</span>
                </div>
                <p className="mt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {p.desc}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
