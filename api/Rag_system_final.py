from langchain_community.document_loaders import UnstructuredPDFLoader
from langchain_community.document_loaders import OnlinePDFLoader
from langchain_ollama import OllamaEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.vectorstores import Chroma
from langchain_ollama import ChatOllama
from flask import Flask, request, jsonify, Response
import os  #Its a module which is a container for functions, classes and other stuff. You cant instantiate it 
from flask_cors import CORS
import json
import numpy as np
import datetime
import shutil

app = Flask(__name__)
#CORS is needed to allow cross domain requests - Its causing file uploads to not be successful without it
CORS(app)

#A generator is a special type of function that, instead of returning a single value and terminating,
#yields a sequence of values over time. When a generator yields a value, it pauses its execution, returns that 
# value, and then resumes from where it left off the next time it's called (e.g., in a for loop).

@app.route('/')
def hello():
    return "Hello from Flask!"

@app.route('/upload', methods=['POST'])
def upload_file_create_embeddings():
    if 'userfile' not in request.files:
        return (jsonify({"error": "No file part"}), 400)
    
    #Uploading the file
    #Getting the file and the chatId from the request
    file = request.files['userfile']
    chatId = request.form['chatId']
    print(chatId)

    #Making the respective directories
    chat_uploads_dir = os.path.join("uploads", chatId)
    chat_chunks_dir = os.path.join("Chunks", chatId)
    os.makedirs(chat_uploads_dir, exist_ok=True)
    os.makedirs(chat_chunks_dir, exist_ok=True)

    #Saving the file uploaded
    doc_path = os.path.join(chat_uploads_dir, file.filename)
    file.save(doc_path)
    
    loader = UnstructuredPDFLoader(file_path=doc_path)
    #data is a list of document objects - a page might be parsed into a single document object
    data = loader.load()
    print("done loading....")

    text_splitter = RecursiveCharacterTextSplitter(chunk_size=2500, chunk_overlap=500)
    chunks = text_splitter.split_documents(data)
    print("done splitting....")
    print(f"Number of chunks: {len(chunks)}")

    #Setting up the embedding model
    embeddings_model = OllamaEmbeddings(model="nomic-embed-text")

    #This is for chunking,embedding and saving the chunks with its embeddings on the disk
    for idx,doc in enumerate(chunks,start=1):
        embedding_vector = embeddings_model.embed_query(doc.page_content)
        chunk_data = {
            "text": doc.page_content,
            "embedding": embedding_vector
        }
        chunk_filename = f"{file.filename}_{idx}.json"
        with open(os.path.join(chat_chunks_dir, chunk_filename), "w", encoding="utf-8") as f:
            json.dump(chunk_data, f, ensure_ascii=False, indent=2)

    return (jsonify({"message": "Upload successful"}), 200)


#Will be using this to compare vectors
def cosine_similarity(vec1, vec2):
    v1 = np.array(vec1)
    v2 = np.array(vec2)
    return np.dot(v1, v2) / (np.linalg.norm(v1) * np.linalg.norm(v2))



@app.route('/chat', methods=['POST'])
def chat():
    if request.is_json:
        query = request.json.get("message", "")
        chatHistory = request.json.get("curChat",[])
        chatId = request.json.get("chatId", "")
    else:
        return  (jsonify({"message": "Provide a valid query"}), 400)
    
    llm = ChatOllama(model="llama3.2", reasoning=False)   
    #llm.invoke("/set nothink")   
    embeddings_model = OllamaEmbeddings(model="nomic-embed-text")
    query_embedding =  embeddings_model.embed_query(query)

    def genresponse():
        #If the user provides a greeting
        finalResponse = ""
        greeting_keywords = ["hi", "hello", "hey", "good morning", "good afternoon", "good evening"]
        for greet in greeting_keywords:
            if (query.lower().startswith(greet)):
                prompt = f"""Respond to the user's greeting with an appropriate greeting. And the answer you provide
                should be like a human respose. Do not try to continue the conversation, just greet the user
                User's greeting - {query}"""

                #Streaming the response
                for piece in llm.stream(prompt):
                    if piece.content:
                    #Server side events have a specific format we have to follow
                        finalResponse += piece.content
                        yield f"data: {json.dumps({'piece': piece.content})}\n\n"
                
                yield f"data: {json.dumps({'done': True})}\n\n"
                return
            
                #response = llm.invoke(prompt)
                #return jsonify({"response": response.content})

        chat_chunks_dir = os.path.join("Chunks", chatId)
        loaded_chunks = []
        chatHisStr = str(chatHistory)

        if os.path.exists(chat_chunks_dir) and os.listdir(chat_chunks_dir):
            for file in os.listdir(chat_chunks_dir):
                with open(os.path.join(chat_chunks_dir, file), "r", encoding="utf-8") as f:
                    #Loading in the chunk from the disk
                    chunk_data = json.load(f)
                    #Performing cosine similarity between the query and the embedding in the chunk.json
                    similarity = cosine_similarity(query_embedding, chunk_data["embedding"])
                    #Storing the chunk with its similarity score
                    loaded_chunks.append({
                        "text": chunk_data["text"],
                        #Similarity is a numpy float so we are converting it
                        "similarity": float(similarity)
                    })
            #Reversing the list and obtaining the top 4 chunks
            top_4_chunks = sorted(loaded_chunks, key=lambda x: x["similarity"], reverse=True)[:4]
            print("Retrieved top 4 chunks and moving on")

            #Now will join the 4 different chunks into a single string, which will then be passed into llama3.1
            context = ""
            for idx, chunk in enumerate(top_4_chunks, start=1):
                context += f"Context piece {idx} - "
                context += chunk["text"]
                context += "\n\n\n\n"

            prompt = ""
            if (len(chatHistory)>20):
                promptTemp = f"""I'll be providing you with chat history. Summarize it succintly so that it can later be 
                passed into a model to help it tailor its answer
                Chat history - {chatHisStr}"""
                response = llm.invoke(promptTemp)

                prompt = f"""
                You are a retrieval-augmented chatbot. You will be given:
                1. The user's query
                2. Context (split into 4 context pieces)
                3. Chat history

                Your reasoning process:
                - First, understand the user's intent.
                - If the query relates to the provided context, use the context to answer. 
                - You may summarize multiple context pieces if needed.
                - Do not mention context piece numbers.
                - If the query does not relate to the context, answer from your own general knowledge.
                - If the query is about your own capabilities, purpose, or how you work, answer honestly using your own knowledge (even if context is unrelated).
                - Only say "I do not know" if:
                - The query is unrelated to the context AND
                - It is not something you can reasonably answer from your knowledge base.

                This is the User's query: {query}
                This is the Context: {context}
                This is the Chat history summary: {response.content}

                Output:
                Respond naturally like a human, integrating relevant information from context and/or chat history when appropriate. Use markdown if it improves clarity. Also never reiterate
                the user's question. Start with the answer directly. ONLY USE THE CHAT HISTORY TO TAILOR YOUR ANSWER
                WHEN THE USERS QUESTION IS RELATED TO THE PREVIOUS QUESTIONS THEY ASKED
                """
            else:
                prompt = f"""
                You are a retrieval-augmented chatbot. You will be given:
                1. The user's query
                2. Context (split into 4 context pieces)
                3. Chat history

                Your reasoning process:
                - First, understand the user's intent.
                - If the query relates to the provided context, use the context to answer. 
                - You may summarize multiple context pieces if needed.
                - Do not mention context piece numbers.
                - If the query does not relate to the context, answer from your own general knowledge.
                - If the query is about your own capabilities, purpose, or how you work, answer honestly using your own knowledge (even if context is unrelated).
                - Only say "I do not know" if:
                - The query is unrelated to the context AND
                - It is not something you can reasonably answer from your knowledge base.

                This is the User's query: {query}
                This is the Context: {context}
                This is the Chat history: {chatHisStr}

                Output:
                Respond naturally like a human, integrating relevant information from context and/or chat history when appropriate. Use markdown if it improves clarity. Also never reiterate
                the user's question. Start with the answer directly. ONLY USE THE CHAT HISTORY TO TAILOR YOUR ANSWER
                WHEN THE USERS QUESTION IS RELATED TO THE PREVIOUS QUESTIONS THEY ASKED
                """
        #This case is for when the user hasn't uploaded any file
        else:
            if not loaded_chunks:
                prompt = f"""You are a helpful AI assistant. Answer the user's question using your general knowledge.
                If you need specific document context to answer accurately, let the user know they can upload relevant documents.
                
                User's question: {query}
                Chat history: {chatHisStr}
                
                Respond naturally and helpfully. Use the chat history only if it's relevant to the current question."""
                
                for piece in llm.stream(prompt):
                    if piece.content:
                        finalResponse += piece.content
                        yield f"data: {json.dumps({'piece': piece.content})}\n\n"
                
                yield f"data: {json.dumps({'done': True})}\n\n"
                return

        print("current time before generation:", datetime.datetime.now())
        #Trying to implement streaming of the chatbot response
        #We are basically using generator functions - which are basically iterables which yield value one by one
        #You can think of it as internally using the .next() function. So stream is a generator function and we are 
        #making our chat also a generator function
        #The yield keyword pauses the execution of a function and saves it state
        for piece in llm.stream(prompt):
            if piece.content:
                #Server side events have a specific format we have to follow
                finalResponse += piece.content
                yield f"data: {json.dumps({'piece': piece.content,'done':False})}\n\n"
                
        yield f"data: {json.dumps({'piece':"",'done': True})}\n\n"
        print("current time after generation:", datetime.datetime.now())
        return 
    
    #So we made a generator function which we are returning in a Response object
    #We cannot directly return the generator function because flask would completely iterate through it
    #and then wrap the finished product in a Response object and send it. Thats why we have to create a Response
    #object and put the generator function there. When flask comes across the generator function in its Response object
    #it realizes that its a server side event and will keep the connection open
    return Response(genresponse(), mimetype='text/plain')

    #response = llm.invoke(prompt)
    #return jsonify({"response": response.content})

@app.route('/chatRenamer', methods=['POST'])
def chatRenamer():
    if request.is_json:
        query = request.json.get("query", "")
        chatbotResp = request.json.get("chatbotResp","")
    else:
        return  (jsonify({"message": "Provide a valid query"}), 400)
    
    prompt = f""" You are a chat title generator.
    Based on the following user query and chatbot response, create a concise chat title of 3-4 words.
    The title should be a summary of the conversation.
    Return only the title and nothing else in the format
    title: 

    User Query: {query}
    Chatbot Response: {chatbotResp}"""

    llm = ChatOllama(model="qwen3:1.7b", reasoning=False)
    response = llm.invoke(prompt)
    return jsonify({"response": response.content})


@app.route('/deleteChat', methods=['POST'])
def delete_chat():
    #Delete a chat and its associated embeddings
    if request.is_json:
        chatId = request.json.get("chatId", "")
        deleteAll = request.json.get("deleteAll", False)
    else:
        return (jsonify({"message": "Provide a valid chat ID"}), 400)
    
    try:
        if deleteAll:
            if os.path.exists("Chunks"):
                shutil.rmtree("Chunks")
            if os.path.exists("uploads"):
                shutil.rmtree("uploads")
        
        if chatId:
            # Delete chat-specific directories
            chat_chunks_dir = os.path.join("Chunks", chatId)
            chat_uploads_dir = os.path.join("uploads", chatId)

            if os.path.exists(chat_chunks_dir):
                shutil.rmtree(chat_chunks_dir)
            
            if os.path.exists(chat_uploads_dir):
                shutil.rmtree(chat_uploads_dir)
            
            return jsonify({"message": f"Chat {chatId} deleted successfully"})
    except Exception as e:
        return (jsonify({"error": f"Failed to delete chat: {str(e)}"}), 500)

if __name__ == "__main__":
    app.run(debug=True)