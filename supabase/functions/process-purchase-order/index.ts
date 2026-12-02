import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Allowed MIME types for file processing
const allowedFileTypes = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

// Schema validation for purchase order processing
const purchaseOrderSchema = z.object({
  fileContent: z.string()
    .min(1, "Contenido del archivo es requerido")
    .max(10 * 1024 * 1024, "El archivo es demasiado grande (máximo 10MB)"), // Base64 ~10MB max
  fileType: z.string()
    .refine(
      (val) => allowedFileTypes.some(t => val.startsWith(t.split('/')[0]) || val === t),
      { message: "Tipo de archivo no permitido. Use: imagen, PDF o Excel" }
    ),
  fileName: z.string()
    .min(1, "Nombre del archivo es requerido")
    .max(255, "Nombre del archivo muy largo"),
  // "factura": lee una factura de venta de BBM (numero, fecha, subtotal, IVA,
  // total). "soporte_costo": lee la factura, recibo o cuenta de cobro de un
  // PROVEEDOR para cargarla como costo del evento. Sin este campo se comporta
  // como siempre (cotizacion / OC).
  tipoDocumento: z.enum(['cotizacion', 'factura', 'soporte_costo']).optional(),
});

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Authentication check - verify user is logged in
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      console.error('No authorization header provided');
      return new Response(
        JSON.stringify({ success: false, error: 'No autorizado - Se requiere autenticación' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Verify the user token
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    
    const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    });

    const { data: { user }, error: authError } = await supabaseClient.auth.getUser();
    
    if (authError || !user) {
      console.error('Authentication failed:', authError?.message);
      return new Response(
        JSON.stringify({ success: false, error: 'No autorizado - Token inválido' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Authenticated user: ${user.email}`);

    // Parse and validate request body
    let body;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'Body de la petición inválido' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate with zod schema
    const validationResult = purchaseOrderSchema.safeParse(body);
    if (!validationResult.success) {
      const errorMessage = validationResult.error.errors.map(e => e.message).join(', ');
      return new Response(
        JSON.stringify({ success: false, error: errorMessage }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { fileContent, fileType, fileName, tipoDocumento } = validationResult.data;
    
    console.log(`Processing file: ${fileName}, type: ${fileType}`);

    // Antes usaba la pasarela de IA de Lovable (LOVABLE_API_KEY), que deja de
    // existir al salir de Lovable. Ahora va directo a la API de Claude con la
    // clave propia de BBM.
    const ANTHROPIC_API_KEY = Deno.env.get('ANTHROPIC_API_KEY');
    if (!ANTHROPIC_API_KEY) {
      throw new Error('ANTHROPIC_API_KEY no esta configurada en los secretos de Supabase');
    }
    const MODELO = Deno.env.get('ANTHROPIC_MODEL') || 'claude-sonnet-4-5';

    // Common prompt for extraction
    const promptFactura = `Esta es una FACTURA DE VENTA emitida por BBM Producciones / Big Brand Moments (NIT 902.080.383-1) a un cliente.
Extrae exactamente lo que dice la factura:

- numeroFactura: el número o consecutivo de la factura tal como aparece (con prefijo si lo tiene, ej. "FE-123" o "BBM 45").
- fechaFactura: la fecha de EXPEDICIÓN/EMISIÓN de la factura en formato YYYY-MM-DD (no la de vencimiento).
- subtotal: valor antes de IVA (subtotal / base gravable / total bruto), solo número sin símbolos ni separadores.
- iva: valor del IVA, solo número.
- total: total a pagar con IVA, solo número.
- cliente: razón social del cliente al que se le factura.

Si un dato no aparece, devuelve null. No inventes.

Responde ÚNICAMENTE con un JSON válido:
{
  "numeroFactura": "<texto o null>",
  "fechaFactura": "<YYYY-MM-DD o null>",
  "subtotal": <número o null>,
  "iva": <número o null>,
  "total": <número o null>,
  "cliente": "<texto o null>",
  "confianza": "<alta, media, baja>"
}`;

    const promptSoporteCosto = `Este documento es un SOPORTE DE UN COSTO de BBM Producciones / Big Brand Moments (NIT 902.080.383-1 o 901.xxx): una factura, recibo, cuenta de cobro o comprobante que un PROVEEDOR o una persona le cobra a BBM.
Extrae:

- proveedor: nombre o razón social de quien COBRA (el emisor / vendedor / quien firma la cuenta de cobro). NUNCA BBM, BBM Producciones ni Big Brand Moments: ellos son quien paga.
- nitProveedor: NIT o cédula de quien cobra, si aparece.
- numeroDocumento: número de la factura, recibo o cuenta de cobro, tal como aparece.
- fecha: fecha del documento en formato YYYY-MM-DD.
- concepto: qué se cobró, en una frase corta en español (máximo 80 caracteres). Ej: "Alquiler de pantalla LED 3x2", "Transporte de montaje".
- subtotal: valor antes de IVA, solo número sin símbolos ni separadores.
- iva: valor del IVA, solo número (0 si no tiene IVA).
- total: valor total cobrado (lo que se paga), solo número.

Si un dato no aparece, devuelve null. No inventes. Si solo hay un valor (cuenta de cobro sin IVA), ponlo en subtotal y en total.

Responde ÚNICAMENTE con un JSON válido:
{
  "proveedor": "<texto o null>",
  "nitProveedor": "<texto o null>",
  "numeroDocumento": "<texto o null>",
  "fecha": "<YYYY-MM-DD o null>",
  "concepto": "<texto o null>",
  "subtotal": <número o null>,
  "iva": <número o null>,
  "total": <número o null>,
  "confianza": "<alta, media, baja>"
}`;

    const extractionPromptCotizacion = `Analiza esta cotización, Orden de Compra o factura y extrae:

## 1. VALORES MONETARIOS:

1. **Ingreso Bruto**: El valor del producto o servicio SIN impuestos. Busca:
   - "Total Bruto", "Subtotal", "Base", "Neto", "Valor antes de IVA", "Base gravable"

2. **Ingreso Total**: El valor TOTAL incluyendo impuestos. Busca:
   - "Total a Pagar", "Total", "Gran Total", "Valor Total", "Total con IVA"

## 2. ÍTEMS DE INVENTARIO:

Extrae los ítems/productos/servicios listados en el documento. Hay dos posibles formatos:

**Formato A - Una fila por ítem (cada fila de la tabla es un ítem individual):**
La cotización tiene una tabla con columnas como: Ítem | Descripción | Cantidad
Cada fila representa UN ítem con descripción corta (1-2 líneas).
Por cada fila, extrae la descripción y cantidad como un ítem separado.

**Formato B - Un ítem con descripción larga (bloque de texto con múltiples elementos):**
La tabla tiene pocas filas (ej: 1-3), pero la celda de "Descripción" de cada fila contiene un BLOQUE GRANDE de texto con múltiples líneas describiendo muchos elementos o servicios incluidos.
Ejemplo: Una fila con Ítem="SONIDO", Cantidad=1, y Descripción con 20+ líneas describiendo todos los equipos incluidos.

REGLA CRÍTICA PARA FORMATO B:
- NO descomponer el bloque de texto en múltiples ítems
- Mantener TODO el texto de la descripción como UN SOLO ítem
- Preservar los saltos de línea dentro del texto
- Usar la cantidad de la fila original (no extraer cantidades del texto interno)

CÓMO DISTINGUIR:
- Formato A: Muchas filas en la tabla (5, 10, 20+), cada una con descripción corta
- Formato B: Pocas filas (1-5), pero descripciones muy largas con múltiples líneas de texto

IMPORTANTE:
- Extrae los números monetarios SIN símbolos de moneda
- Si no identificas un valor, devuelve null
- La cantidad debe ser un número (ej: 2, 1.5, 10)
- Para Formato B, preserva el texto completo incluyendo saltos de línea

Responde ÚNICAMENTE con un JSON válido en este formato exacto:
{
  "ingresoBruto": <número o null>,
  "ingresoTotal": <número o null>,
  "moneda": "<código de moneda: COP, USD, EUR>",
  "confianza": "<alta, media, baja>",
  "detallesExtraidos": "<breve descripción de lo que encontraste>",
  "inventarioItems": [
    { "material": "<descripción completa del ítem>", "cantidad": <número> }
  ]
}

Si no encuentras ítems de inventario, devuelve "inventarioItems": []`;

    const extractionPrompt =
      tipoDocumento === 'factura' ? promptFactura
      : tipoDocumento === 'soporte_costo' ? promptSoporteCosto
      : extractionPromptCotizacion;

    // El front manda imagenes y PDF como data URL ("data:<tipo>;base64,<datos>").
    const separarDataUrl = (valor: string) => {
      const m = valor.match(/^data:([^;]+);base64,(.*)$/s);
      return m ? { tipo: m[1], datos: m[2] } : { tipo: fileType, datos: valor };
    };

    let messageContent: any[];
    if (fileType.startsWith('image/')) {
      const { tipo, datos } = separarDataUrl(fileContent);
      messageContent = [
        { type: 'image', source: { type: 'base64', media_type: tipo, data: datos } },
        { type: 'text', text: extractionPrompt },
      ];
    } else if (fileType === 'application/pdf') {
      const { datos } = separarDataUrl(fileContent);
      messageContent = [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: datos } },
        { type: 'text', text: extractionPrompt },
      ];
    } else {
      // Excel o texto: llega como texto plano.
      messageContent = [
        { type: 'text', text: `${extractionPrompt}\n\nContenido del archivo (${fileName}):\n\n${fileContent}` },
      ];
    }

    console.log(`Llamando a la API de Claude (${MODELO})...`);

    const llamar = (modelo: string) => fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: modelo,
        max_tokens: 4096,
        messages: [{ role: 'user', content: messageContent }],
      }),
    });

    let response = await llamar(MODELO);

    // 404 = ese modelo ya no existe (Anthropic retira modelos viejos). En vez
    // de dejar el planner sin lectura de documentos, se pregunta a la API que
    // modelos hay y se usa el Sonnet mas reciente.
    if (response.status === 404) {
      try {
        const lista = await fetch('https://api.anthropic.com/v1/models?limit=100', {
          headers: { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        });
        const modelos = ((await lista.json())?.data || []) as { id: string; created_at?: string }[];
        const sonnet = modelos
          .filter((m) => /sonnet/i.test(m.id))
          .sort((x, y) => (y.created_at || '').localeCompare(x.created_at || ''))[0];
        const respaldo = sonnet?.id || modelos[0]?.id;
        if (respaldo && respaldo !== MODELO) {
          console.log(`Modelo ${MODELO} no disponible; se usa ${respaldo}`);
          response = await llamar(respaldo);
        }
      } catch (e) {
        console.error('No se pudo listar los modelos:', e);
      }
    }

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Error de la API de Claude:', response.status, errorText);

      if (response.status === 429) {
        return new Response(JSON.stringify({
          success: false,
          error: 'Límite de solicitudes excedido. Intenta de nuevo en unos minutos.'
        }), { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
      if (response.status === 401 || response.status === 403) {
        return new Response(JSON.stringify({
          success: false,
          error: 'La clave de la API de Claude no es válida. Revísala en los secretos de Supabase.'
        }), { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      throw new Error(`Error de la API de Claude: ${response.status} ${errorText.slice(0, 200)}`);
    }

    const data = await response.json();
    const aiResponse = (data.content || [])
      .filter((b: any) => b.type === 'text')
      .map((b: any) => b.text)
      .join('\n');
    
    console.log('AI Response:', aiResponse);

    if (!aiResponse) {
      throw new Error('No response from AI');
    }

    // Parse the JSON response from AI
    let extractedData;
    try {
      // Try to extract JSON from the response (in case there's extra text)
      const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        extractedData = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('No JSON found in response');
      }
    } catch (parseError) {
      console.error('Error parsing AI response:', parseError);
      extractedData = {
        ingresoBruto: null,
        ingresoTotal: null,
        moneda: 'COP',
        confianza: 'baja',
        detallesExtraidos: 'No se pudo extraer información del documento'
      };
    }

    console.log('Extracted data:', extractedData);

    return new Response(JSON.stringify({
      success: true,
      data: extractedData
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Error processing purchase order:', error);
    return new Response(JSON.stringify({ 
      success: false,
      error: error instanceof Error ? error.message : 'Error desconocido' 
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
