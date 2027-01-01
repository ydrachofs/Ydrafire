package com.apex.muselive.character

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.view.View
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * Personagem da Muse Live desenhada por codigo, em camadas com
 * profundidade (parallax, sombra, brilho): cabelo atras, corpo, rosto,
 * olhos com iris/piscada/olhar, sobrancelhas por emocao, boca que segue
 * a voz, bochechas, franja e bracos que acenam.
 *
 * Sem nenhum botao: esta e a tela que vai espelhada/compartilhada na live.
 * A interface publica e o contrato que um futuro modelo GLB/VRM tambem
 * implementaria: setEmotion, setSpeakingLevel, setGaze, wave.
 */
class ProceduralCharacterView(context: Context) : View(context) {

    @Volatile private var emotion: Emotion = Emotion.NEUTRAL
    @Volatile private var intensity: Float = 0.6f
    @Volatile private var speakingLevel: Float = 0f
    @Volatile private var gazeX: Float = 0f
    @Volatile private var gazeY: Float = 0f
    @Volatile private var waveUntilMs: Long = 0L

    private var startMs: Long = System.currentTimeMillis()
    private var nextBlinkMs: Long = startMs + 2200
    private var blinkStartMs: Long = 0L

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val path = Path()

    fun setEmotion(emotion: Emotion, intensity: Float = 0.7f) {
        this.emotion = emotion
        this.intensity = intensity.coerceIn(0f, 1f)
    }

    /** Chamado pela voz (0..1) varias vezes por segundo enquanto fala. */
    fun setSpeakingLevel(level: Float) {
        speakingLevel = level.coerceIn(0f, 1f)
    }

    fun setGaze(x: Float, y: Float) {
        gazeX = x.coerceIn(-1f, 1f)
        gazeY = y.coerceIn(-1f, 1f)
    }

    fun wave(durationMs: Long = 2600L) {
        waveUntilMs = System.currentTimeMillis() + durationMs
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        startMs = System.currentTimeMillis()
        postInvalidateOnAnimation()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val now = System.currentTimeMillis()
        val t = (now - startMs) / 1000f
        val w = width.toFloat()
        val h = height.toFloat()
        if (w == 0f || h == 0f) return
        val u = minOf(w, h) / 100f // unidade base

        drawBackground(canvas, w, h, t)

        // Vida procedural: respiracao, balanco e inclinacao da cabeca.
        val breathe = sin(t * 1.6f) * 0.6f * u
        val sway = sin(t * 0.7f) * 1.1f * u
        val headTilt = when (emotion) {
            Emotion.SHY -> 4f
            Emotion.THINKING -> -5f
            Emotion.LOVE -> 3f
            else -> sin(t * 0.5f) * 1.6f
        } * (0.5f + intensity * 0.5f)

        val cx = w / 2f + sway
        val headCy = h * 0.40f + breathe
        val headR = 21f * u

        // Sombra no chao (profundidade).
        paint.shader = null
        paint.color = Color.argb(70, 0, 0, 0)
        canvas.drawOval(RectF(cx - 26 * u, h * 0.93f, cx + 26 * u, h * 0.97f), paint)

        drawBackHair(canvas, cx, headCy, headR, u, t)
        drawBody(canvas, cx, headCy, headR, u, breathe)
        drawArm(canvas, cx, headCy, headR, u, t, now)

        canvas.save()
        canvas.rotate(headTilt, cx, headCy)
        drawFace(canvas, cx, headCy, headR, u)
        drawEyes(canvas, cx, headCy, headR, u, now)
        drawBrows(canvas, cx, headCy, headR, u)
        drawMouth(canvas, cx, headCy, headR, u, t)
        drawFrontHair(canvas, cx, headCy, headR, u)
        canvas.restore()

        if (emotion == Emotion.LOVE || emotion == Emotion.EXCITED) {
            drawSparkles(canvas, cx, headCy, headR, u, t)
        }

        // ~30fps: fluido para a live sem torrar bateria/CPU do celular.
        postInvalidateDelayed(33L)
    }

    private fun drawBackground(canvas: Canvas, w: Float, h: Float, t: Float) {
        paint.shader = LinearGradient(
            0f, 0f, 0f, h,
            intArrayOf(Color.rgb(26, 10, 46), Color.rgb(58, 22, 92), Color.rgb(18, 8, 34)),
            null, Shader.TileMode.CLAMP
        )
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = RadialGradient(
            w / 2f, h * 0.40f, minOf(w, h) * 0.55f,
            Color.argb(90, 168, 110, 255), Color.TRANSPARENT, Shader.TileMode.CLAMP
        )
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null
        // Particulas subindo devagar.
        paint.color = Color.argb(110, 220, 190, 255)
        for (i in 0 until 26) {
            val px = ((i * 137.5f) % 100f) / 100f * w
            val speed = 0.008f + (i % 5) * 0.002f
            val py = h - (((t * speed + i * 0.173f) % 1f) * h)
            canvas.drawCircle(px, py, (1.2f + (i % 3)) * (minOf(w, h) / 400f), paint)
        }
    }

    private fun drawBackHair(canvas: Canvas, cx: Float, cy: Float, r: Float, u: Float, t: Float) {
        paint.shader = LinearGradient(
            cx, cy - r, cx, cy + r * 2.6f,
            intArrayOf(Color.rgb(96, 52, 168), Color.rgb(52, 24, 102)),
            null, Shader.TileMode.CLAMP
        )
        val swayHair = sin(t * 0.9f) * 1.4f * u
        path.reset()
        path.moveTo(cx - r * 1.12f, cy - r * 0.55f)
        path.cubicTo(cx - r * 1.35f, cy + r * 0.9f, cx - r * 1.05f + swayHair, cy + r * 2.5f, cx - r * 0.55f + swayHair, cy + r * 2.75f)
        path.lineTo(cx + r * 0.55f + swayHair, cy + r * 2.75f)
        path.cubicTo(cx + r * 1.05f + swayHair, cy + r * 2.5f, cx + r * 1.35f, cy + r * 0.9f, cx + r * 1.12f, cy - r * 0.55f)
        path.cubicTo(cx + r * 0.7f, cy - r * 1.35f, cx - r * 0.7f, cy - r * 1.35f, cx - r * 1.12f, cy - r * 0.55f)
        path.close()
        canvas.drawPath(path, paint)
        paint.shader = null
    }

    private fun drawBody(canvas: Canvas, cx: Float, headCy: Float, r: Float, u: Float, breathe: Float) {
        val shoulderY = headCy + r * 1.28f + breathe * 0.4f
        // Pescoco.
        paint.color = Color.rgb(246, 205, 182)
        canvas.drawRect(RectF(cx - 3.2f * u, headCy + r * 0.72f, cx + 3.2f * u, shoulderY + 2 * u), paint)
        // Vestido/roupa com degradê.
        paint.shader = LinearGradient(
            cx, shoulderY, cx, shoulderY + 34 * u,
            intArrayOf(Color.rgb(64, 34, 110), Color.rgb(34, 16, 66)),
            null, Shader.TileMode.CLAMP
        )
        path.reset()
        path.moveTo(cx - 7f * u, shoulderY)
        path.cubicTo(cx - 17f * u, shoulderY + 2 * u, cx - 19f * u, shoulderY + 16 * u, cx - 21f * u, shoulderY + 34 * u)
        path.lineTo(cx + 21f * u, shoulderY + 34 * u)
        path.cubicTo(cx + 19f * u, shoulderY + 16 * u, cx + 17f * u, shoulderY + 2 * u, cx + 7f * u, shoulderY)
        path.cubicTo(cx + 3f * u, shoulderY + 4.5f * u, cx - 3f * u, shoulderY + 4.5f * u, cx - 7f * u, shoulderY)
        path.close()
        canvas.drawPath(path, paint)
        paint.shader = null
        // Gola e pingente.
        paint.color = Color.rgb(196, 154, 255)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.1f * u
        canvas.drawArc(RectF(cx - 6.5f * u, shoulderY - 2.5f * u, cx + 6.5f * u, shoulderY + 6 * u), 15f, 150f, false, paint)
        paint.style = Paint.Style.FILL
        paint.color = Color.rgb(255, 205, 92)
        canvas.drawCircle(cx, shoulderY + 5.2f * u, 1.7f * u, paint)
    }

    private fun drawArm(canvas: Canvas, cx: Float, headCy: Float, r: Float, u: Float, t: Float, now: Long) {
        val shoulderX = cx + 15.5f * u
        val shoulderY = headCy + r * 1.45f
        val waving = now < waveUntilMs
        paint.color = Color.rgb(246, 205, 182)
        paint.style = Paint.Style.STROKE
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeWidth = 4.6f * u
        if (waving) {
            val waveAngle = sin(t * 9f) * 0.45f
            val handX = shoulderX + sin(waveAngle + 0.5f) * 15f * u
            val handY = shoulderY - cos(waveAngle + 0.5f) * 15f * u
            canvas.drawLine(shoulderX, shoulderY, handX, handY, paint)
            paint.style = Paint.Style.FILL
            canvas.drawCircle(handX, handY, 3.1f * u, paint)
        } else {
            val idleSway = sin(t * 1.1f) * 1.2f * u
            canvas.drawLine(shoulderX, shoulderY, shoulderX + 5f * u + idleSway, shoulderY + 16f * u, paint)
            paint.style = Paint.Style.FILL
            canvas.drawCircle(shoulderX + 5f * u + idleSway, shoulderY + 16.5f * u, 2.9f * u, paint)
        }
        // Braco esquerdo relaxado.
        paint.style = Paint.Style.STROKE
        val leftShoulderX = cx - 15.5f * u
        canvas.drawLine(leftShoulderX, shoulderY, leftShoulderX - 5f * u, shoulderY + 16f * u, paint)
        paint.style = Paint.Style.FILL
        canvas.drawCircle(leftShoulderX - 5f * u, shoulderY + 16.5f * u, 2.9f * u, paint)
    }

    private fun drawFace(canvas: Canvas, cx: Float, cy: Float, r: Float, u: Float) {
        // Orelhas.
        paint.color = Color.rgb(250, 214, 192)
        canvas.drawOval(RectF(cx - r * 0.98f, cy - 1f * u, cx - r * 0.78f, cy + 5f * u), paint)
        canvas.drawOval(RectF(cx + r * 0.78f, cy - 1f * u, cx + r * 0.98f, cy + 5f * u), paint)
        // Rosto com luz suave.
        paint.shader = RadialGradient(
            cx - r * 0.25f, cy - r * 0.35f, r * 1.5f,
            intArrayOf(Color.rgb(255, 232, 216), Color.rgb(248, 205, 180)),
            null, Shader.TileMode.CLAMP
        )
        path.reset()
        path.moveTo(cx - r * 0.82f, cy - r * 0.55f)
        path.cubicTo(cx - r * 0.88f, cy + r * 0.45f, cx - r * 0.42f, cy + r * 0.98f, cx, cy + r * 1.0f)
        path.cubicTo(cx + r * 0.42f, cy + r * 0.98f, cx + r * 0.88f, cy + r * 0.45f, cx + r * 0.82f, cy - r * 0.55f)
        path.cubicTo(cx + r * 0.55f, cy - r * 1.08f, cx - r * 0.55f, cy - r * 1.08f, cx - r * 0.82f, cy - r * 0.55f)
        path.close()
        canvas.drawPath(path, paint)
        paint.shader = null
        // Bochechas.
        val blushAlpha = when (emotion) {
            Emotion.SHY, Emotion.LOVE -> 130
            Emotion.HAPPY, Emotion.EXCITED -> 90
            else -> 55
        }
        paint.color = Color.argb(blushAlpha, 255, 130, 160)
        canvas.drawOval(RectF(cx - r * 0.72f, cy + r * 0.30f, cx - r * 0.34f, cy + r * 0.52f), paint)
        canvas.drawOval(RectF(cx + r * 0.34f, cy + r * 0.30f, cx + r * 0.72f, cy + r * 0.52f), paint)
        // Nariz minimo.
        paint.color = Color.argb(120, 190, 130, 110)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 0.55f * u
        canvas.drawArc(RectF(cx - 1.2f * u, cy + r * 0.28f, cx + 1.2f * u, cy + r * 0.42f), 20f, 120f, false, paint)
        paint.style = Paint.Style.FILL
    }

    private fun blinkScale(now: Long): Float {
        if (emotion == Emotion.SLEEPY) return 0.18f
        if (now >= nextBlinkMs) {
            blinkStartMs = now
            nextBlinkMs = now + 1800 + (now % 1700)
        }
        val elapsed = now - blinkStartMs
        if (elapsed in 0..220) {
            val phase = elapsed / 220f
            return 1f - sin(phase * PI.toFloat()) * 0.92f
        }
        return 1f
    }

    private fun drawEyes(canvas: Canvas, cx: Float, cy: Float, r: Float, u: Float, now: Long) {
        val blink = blinkScale(now)
        val happyArc = (emotion == Emotion.HAPPY || emotion == Emotion.EXCITED || emotion == Emotion.LOVE) &&
            speakingLevel < 0.05f && intensity > 0.75f
        for (side in intArrayOf(-1, 1)) {
            val ex = cx + side * r * 0.36f
            val ey = cy + r * 0.02f
            if (happyArc) {
                paint.color = Color.rgb(58, 32, 84)
                paint.style = Paint.Style.STROKE
                paint.strokeCap = Paint.Cap.ROUND
                paint.strokeWidth = 1.5f * u
                canvas.drawArc(RectF(ex - 4.6f * u, ey - 2.6f * u, ex + 4.6f * u, ey + 3.4f * u), 200f, 140f, false, paint)
                paint.style = Paint.Style.FILL
                continue
            }
            val eyeH = 6.4f * u * blink
            // Branco do olho.
            paint.color = Color.WHITE
            canvas.drawOval(RectF(ex - 4.4f * u, ey - eyeH / 2, ex + 4.4f * u, ey + eyeH / 2), paint)
            if (blink > 0.25f) {
                val irisX = ex + gazeX * 1.7f * u
                val irisY = ey + gazeY * 1.2f * u
                paint.shader = RadialGradient(
                    irisX, irisY, 3.4f * u,
                    intArrayOf(Color.rgb(196, 130, 255), Color.rgb(96, 44, 170)),
                    null, Shader.TileMode.CLAMP
                )
                canvas.drawCircle(irisX, irisY, 3.15f * u * blink.coerceAtLeast(0.45f), paint)
                paint.shader = null
                paint.color = Color.rgb(30, 14, 48)
                canvas.drawCircle(irisX, irisY, 1.55f * u, paint)
                paint.color = Color.WHITE
                canvas.drawCircle(irisX - 1.1f * u, irisY - 1.2f * u, 0.95f * u, paint)
                canvas.drawCircle(irisX + 1.2f * u, irisY + 1.1f * u, 0.5f * u, paint)
            }
            // Cilios / linha superior.
            paint.color = Color.rgb(52, 28, 78)
            paint.style = Paint.Style.STROKE
            paint.strokeCap = Paint.Cap.ROUND
            paint.strokeWidth = 1.35f * u
            canvas.drawArc(
                RectF(ex - 4.7f * u, ey - eyeH / 2 - 0.8f * u, ex + 4.7f * u, ey + eyeH / 2 + 0.8f * u),
                185f, 170f, false, paint
            )
            paint.style = Paint.Style.FILL
        }
    }

    private fun drawBrows(canvas: Canvas, cx: Float, cy: Float, r: Float, u: Float) {
        val lift = when (emotion) {
            Emotion.SURPRISED -> -2.4f
            Emotion.ANGRY -> 1.2f
            Emotion.SAD -> -0.8f
            Emotion.THINKING -> -1.2f
            else -> 0f
        } * intensity
        paint.color = Color.rgb(84, 48, 130)
        paint.style = Paint.Style.STROKE
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeWidth = 1.25f * u
        for (side in intArrayOf(-1, 1)) {
            val bx = cx + side * r * 0.36f
            val by = cy - r * 0.30f + lift * u
            val innerDrop = when (emotion) {
                Emotion.ANGRY -> 1.8f * u
                Emotion.SAD -> -1.4f * u
                else -> 0f
            }
            val innerX = bx - side * 4.4f * u
            val outerX = bx + side * 4.4f * u
            canvas.drawLine(innerX, by + innerDrop, outerX, by - 0.7f * u, paint)
        }
        paint.style = Paint.Style.FILL
    }

    private fun drawMouth(canvas: Canvas, cx: Float, cy: Float, r: Float, u: Float, t: Float) {
        val my = cy + r * 0.58f
        // Boca segue a voz; sem fala, segue a emocao.
        val open = if (speakingLevel > 0.03f) {
            0.15f + speakingLevel * 0.85f
        } else when (emotion) {
            Emotion.SURPRISED -> 0.55f * intensity
            Emotion.EXCITED -> 0.35f * intensity
            else -> 0f
        }
        if (open > 0.06f) {
            val mw = (3.4f + open * 2.2f) * u
            val mh = (1.2f + open * 5.2f) * u
            paint.color = Color.rgb(122, 44, 66)
            canvas.drawOval(RectF(cx - mw, my - mh / 2, cx + mw, my + mh / 2), paint)
            paint.color = Color.rgb(238, 128, 150)
            canvas.drawOval(RectF(cx - mw * 0.62f, my + mh * 0.08f, cx + mw * 0.62f, my + mh * 0.48f), paint)
            paint.color = Color.WHITE
            canvas.drawRect(RectF(cx - mw * 0.8f, my - mh / 2, cx + mw * 0.8f, my - mh / 2 + 1.1f * u), paint)
            return
        }
        paint.style = Paint.Style.STROKE
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeWidth = 1.25f * u
        paint.color = Color.rgb(178, 84, 104)
        when (emotion) {
            Emotion.SAD, Emotion.ANGRY -> canvas.drawArc(
                RectF(cx - 3.6f * u, my + 0.6f * u, cx + 3.6f * u, my + 5.4f * u), 205f, 130f, false, paint
            )
            Emotion.THINKING -> canvas.drawLine(cx - 2.6f * u, my + 1f * u, cx + 2.8f * u, my + 0.2f * u, paint)
            Emotion.SHY -> canvas.drawArc(
                RectF(cx - 2.6f * u, my - 2.2f * u, cx + 2.6f * u, my + 2.4f * u), 25f, 110f, false, paint
            )
            else -> {
                val smile = 2.2f + intensity * 2.4f
                canvas.drawArc(
                    RectF(cx - (3f + intensity * 1.6f) * u, my - smile * u, cx + (3f + intensity * 1.6f) * u, my + smile * u),
                    18f, 144f, false, paint
                )
            }
        }
        paint.style = Paint.Style.FILL
    }

    private fun drawFrontHair(canvas: Canvas, cx: Float, cy: Float, r: Float, u: Float) {
        paint.shader = LinearGradient(
            cx, cy - r * 1.25f, cx, cy + r * 0.4f,
            intArrayOf(Color.rgb(128, 76, 205), Color.rgb(78, 40, 140)),
            null, Shader.TileMode.CLAMP
        )
        // Franja com pontas.
        path.reset()
        path.moveTo(cx - r * 0.92f, cy - r * 0.18f)
        path.cubicTo(cx - r * 0.98f, cy - r * 1.12f, cx - r * 0.45f, cy - r * 1.34f, cx, cy - r * 1.34f)
        path.cubicTo(cx + r * 0.45f, cy - r * 1.34f, cx + r * 0.98f, cy - r * 1.12f, cx + r * 0.92f, cy - r * 0.18f)
        path.lineTo(cx + r * 0.70f, cy - r * 0.52f)
        path.lineTo(cx + r * 0.48f, cy - r * 0.16f)
        path.lineTo(cx + r * 0.24f, cy - r * 0.55f)
        path.lineTo(cx, cy - r * 0.20f)
        path.lineTo(cx - r * 0.24f, cy - r * 0.55f)
        path.lineTo(cx - r * 0.48f, cy - r * 0.16f)
        path.lineTo(cx - r * 0.70f, cy - r * 0.52f)
        path.close()
        canvas.drawPath(path, paint)
        // Mechas laterais.
        for (side in intArrayOf(-1, 1)) {
            path.reset()
            val x0 = cx + side * r * 0.86f
            path.moveTo(x0, cy - r * 0.55f)
            path.cubicTo(x0 + side * 2.6f * u, cy + r * 0.5f, x0 + side * 1.4f * u, cy + r * 1.35f, x0 - side * 1.8f * u, cy + r * 1.55f)
            path.cubicTo(x0 - side * 3.4f * u, cy + r * 0.7f, x0 - side * 3.2f * u, cy - r * 0.1f, x0 - side * 2.2f * u, cy - r * 0.62f)
            path.close()
            canvas.drawPath(path, paint)
        }
        paint.shader = null
        // Presilha de estrela.
        paint.color = Color.rgb(255, 205, 92)
        drawStar(canvas, cx + r * 0.58f, cy - r * 0.78f, 2.7f * u)
    }

    private fun drawSparkles(canvas: Canvas, cx: Float, cy: Float, r: Float, u: Float, t: Float) {
        paint.color = Color.argb(200, 255, 190, 230)
        for (i in 0 until 7) {
            val angle = t * 0.9f + i * (2f * PI.toFloat() / 7f)
            val px = cx + cos(angle) * r * 1.22f
            val py = cy + sin(angle) * r * 0.95f
            drawStar(canvas, px, py, (1.3f + (i % 3) * 0.5f) * u)
        }
    }

    private fun drawStar(canvas: Canvas, cx: Float, cy: Float, radius: Float) {
        path.reset()
        for (i in 0 until 10) {
            val angle = -PI.toFloat() / 2f + i * PI.toFloat() / 5f
            val rr = if (i % 2 == 0) radius else radius * 0.45f
            val x = cx + cos(angle) * rr
            val y = cy + sin(angle) * rr
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
        canvas.drawPath(path, paint)
    }
}
