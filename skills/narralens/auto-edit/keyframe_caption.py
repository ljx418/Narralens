"""Offline keyframe hypotheses for approved local stills. Run under heavy guard only.
No provider, network, user preference or project writes. Never use captions as facts.
"""

def main():
    import sys
    if not 2 <= len(sys.argv) <= 13:
        raise SystemExit('expected 1-12 approved keyframes')
    import os, json, re, hashlib, io
    from pathlib import Path
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'
    os.environ['USE_TF'] = '0'
    os.environ['USE_FLAX'] = '0'
    import torch
    from transformers import Florence2Config, Florence2ForConditionalGeneration, CLIPImageProcessor
    from tokenizers import Tokenizer
    from PIL import Image
    from safetensors.torch import load_file
    root = Path(os.environ['NARRALENS_FLORENCE'])
    raw = json.loads((root / 'config.json').read_text())
    vc = raw['vision_config']
    vc.pop('model_type')
    vc['embed_dim'] = vc.pop('dim_embed')
    tc = raw['text_config']
    tc['model_type'] = 'bart'
    config = Florence2Config(vision_config=vc, text_config=tc)
    with torch.device('meta'):
        model = Florence2ForConditionalGeneration(config).eval()
    params = {}
    for k, v in load_file(str(root / 'model.safetensors'), device='cpu').items():
        if k == 'language_model.final_logits_bias':
            if torch.count_nonzero(v):
                raise ValueError('unsupported final bias')
            continue
        if k.startswith('language_model.model.'):
            k = k.replace('language_model.model.', 'model.language_model.')
        elif k.startswith('vision_tower.'):
            k = 'model.' + k.replace('.fn.dw.', '.').replace('.ffn.fn.net.', '.ffn.').replace('.ffn.norm.', '.norm2.')
            k = re.sub('\\.(channel_attn|window_attn)\\.norm\\.', '.norm1.', k).replace('.fn.', '.')
            if '.convs.' in k:
                k = k.replace('.proj.', '.conv.')
        else:
            if k == 'image_projection':
                v = v.T
                k += '.weight'
            k = 'model.multi_modal_projector.' + k.replace('image_pos_embed.', 'image_position_embed.')
        if k in params:
            raise ValueError('duplicate key')
        params[k] = v
    for name in ('lm_head', 'model.language_model.encoder.embed_tokens', 'model.language_model.decoder.embed_tokens'):
        params[name + '.weight'] = params['model.language_model.shared.weight']
    model.load_state_dict(params, strict=True, assign=True)
    del params, v
    model = model.half()
    proc = CLIPImageProcessor.from_json_file(str(root / 'preprocessor_config.json'))
    tok = Tokenizer.from_file(str(root / 'tokenizer.json'))
    results = []
    with torch.inference_mode():
        for index, path in enumerate(sys.argv[1:]):
            with Path(path).open('rb') as source:
                blob = source.read(16 * 1024**2 + 1)
                if len(blob) > 16 * 1024**2:
                    raise ValueError('file size')
            with Image.open(io.BytesIO(blob)) as im:
                if im.width * im.height > 16000000:
                    raise ValueError('image size')
                image = im.convert('RGB')
            pixels = proc(images=image, return_tensors='pt').pixel_values.half()
            image_emb = model.get_image_features(pixels)
            ids = torch.tensor([tok.encode('Describe in detail what is shown in the image.').ids], device='cpu')
            emb = torch.cat([image_emb, model.model.language_model.shared(ids)], dim=1)
            encoder = model.model.language_model.encoder(inputs_embeds=emb, return_dict=True)
            out = model.generate(encoder_outputs=encoder, decoder_start_token_id=2, eos_token_id=2, attention_mask=torch.ones(emb.shape[:2], device='cpu', dtype=torch.long), num_beams=1, do_sample=False, max_new_tokens=64)
            results.append(dict(index=index, sha256=hashlib.sha256(blob).hexdigest(), hypothesis=tok.decode(out[0].tolist())))
            del pixels, image_emb, encoder, emb, out, blob, image
    print(json.dumps(results, ensure_ascii=False))
if __name__ == '__main__':
    main()
